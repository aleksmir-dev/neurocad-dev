// neurocad_dev/front/src/pages/NavCatalogPage.tsx

// The navigator works like a file manager: one folder's contents at a time,
// and you step into folders. Two kinds of entries exist:
//
//   • Папка     — a node you step into; it holds other entries and opens nothing;
//   • Карточка  — a leaf; it opens the interface of its module.
//
// ".." is always the first row: it leaves the folder you are in.
//
// Дерево одно (без делений на «личное/общее пространство»): у каждого
// пользователя своя личная папка — он создаёт карточки в ней; в остальных
// местах карточки и папки создаёт только суперадмин (в т.ч. в личных папках
// пользователей — тогда владелец карточки этот пользователь).
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { api, isCard, isFolder } from "@/lib/api";
import type { NavCardType, NavDomainInfo, NavFolder, NavNode, TrashItem } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Empty,
  Field,
  useToast,
  useBackdropClose,
} from "@/components/ui";
import {
  IconCard,
  IconChevron,
  IconFolder,
  IconPlus,
  IconRefresh,
  IconSettings,
  IconTrash,
  IconUndo,
  IconUp,
} from "@/components/icons";
import { SkeletonRows } from "@/components/Skeleton";
import { NavPropsDialog } from "@/components/NavPropsDialog";
import { errorText } from "@/lib/hooks";
import { useStatusLine } from "@/lib/status";
import { readNavSaved, saveNavScroll, savedNavScroll, writeNavSaved } from "@/lib/navSaved";

interface Crumb {
  id: number;
  name: string;
  /** можно ли в этой папке создавать карточки (право редактирования) */
  canEdit?: boolean;
}

export function NavCatalogPage() {
  const { config, isAdmin } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  /** folders opened so far, top level first; старт — папка, где были (localStorage) */
  const [trail, setTrail] = useState<Crumb[]>(() => {
    const saved = readNavSaved().folderId;
    return saved ? [{ id: saved, name: "" }] : [];
  });
  const [items, setItems] = useState<NavNode[]>([]);
  const [isGuest, setIsGuest] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // «Создать карточку» со страницы «Модули»: { createModule: "htmlpage" }
  const [defaultModule, setDefaultModule] = useState<string | null>(null);
  useEffect(() => {
    const st = (location.state ?? null) as { createModule?: string } | null;
    if (st?.createModule) {
      setCreating(true);
      setDefaultModule(st.createModule);
      navigate("/", { replace: true, state: null });
    }
  }, [location.state, navigate]);
  const [bin, setBin] = useState<TrashItem[] | null>(null);
  // домен ветки (п.13): какой узел редактируем
  const [domainFor, setDomainFor] = useState<NavNode | null>(null);
  // Правый клик по карточке: выделяем её и показываем toolbox (меню действий)
  // в позиции курсора. Слева — открытие одним кликом (папка — вход, карточка — запуск).
  const [menu, setMenu] = useState<{ node: NavNode; x: number; y: number } | null>(null);
  // «Переместить» из toolbox: какой узел перемещаем
  const [moveFor, setMoveFor] = useState<NavNode | null>(null);
  // «Свойства» экземпляра (из toolbox): название, порядок, каталог страниц и т.п.
  const [propsFor, setPropsFor] = useState<NavNode | null>(null);

  const current = trail.length ? trail[trail.length - 1] : null;
  const parent = trail.length > 1 ? trail[trail.length - 2] : null;
  const folderId = current?.id ?? null;

  // Строка контекста в статусбаре (VS Code): права, содержимое.
  useStatusLine(
    isGuest
      ? `Только просмотр · ${items.length} на уровне`
      : `${current ? `Папка «${current.name}»` : "Верхний уровень"} · Внутри: ${items.length}`,
  );

  const skipLanding = new URLSearchParams(location.search).get("nav") === "1";
  const load = useCallback(async (folder: number | null) => {
    setLoading(true);
    setError(null);
    try {
      if (folder !== null) {
        const node = await api.navNode(folder);
        setItems(node.children ?? []);
        const crumbs = (node.path ?? [{ id: node.id, name: node.name }]).map((p) => ({ id: p.id, name: p.name }));
        // право на добавление в текущей папке — из самой папки (последний пункт пути)
        setTrail(crumbs.map((c, i) => (i === crumbs.length - 1 ? { ...c, canEdit: node.canEdit } : c)));
        return;
      }
      const tree = await api.navTree("personal");
      // домен экземпляра webapp: на "/" открываем стартовую карточку (если задана).
      // Пункт меню «Навигатор» ведёт на /?nav=1 — там стартовую карточку НЕ открываем:
      // пользователь явно попросил дерево навигатора.
      if (!skipLanding && tree.landingNavId && tree.landingModule) {
        navigate(`/core/${tree.landingModule}/${tree.landingNavId}`, { replace: true });
        return;
      }
      setItems(tree.items);
      setIsGuest(tree.isGuest);
      setTrail([]);
    } catch (err) {
      // сохранённой папки больше нет (удалена) — открываем с верхнего уровня
      if (folder !== null) {
        writeNavSaved({ folderId: null });
        setTrail([]);
        return;
      }
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [skipLanding, navigate]);

  useEffect(() => {
    void load(folderId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only on folder
  }, [folderId, load]);

  // Запоминаем в браузере, в какой папке мы были (чтобы вернуться туда же).
  useEffect(() => {
    if (!loading) writeNavSaved({ folderId: current?.id ?? null });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только по смене папки
  }, [loading, folderId]);

  // Прокрутка: прокручивается только область карточек (.nav-scroll) — шапка
  // с кнопками закреплена. Слушаем её и сохраняем позицию для текущей папки;
  // после загрузки папки — возвращаем.
  const folderRef = useRef<number | null>(folderId);
  folderRef.current = folderId;
  useEffect(() => {
    const el = document.querySelector<HTMLElement>(".nav-scroll");
    if (!el) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => saveNavScroll(folderRef.current, el.scrollTop));
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);
  useEffect(() => {
    if (loading) return;
    const el = document.querySelector<HTMLElement>(".nav-scroll");
    if (!el) return;
    // та же папка после обновления списка — не дёргаем; после смены папки —
    // её сохранённая позиция (для новой папки — 0)
    const want = savedNavScroll(folderId);
    el.scrollTop = Math.min(want, Math.max(0, el.scrollHeight - el.clientHeight));
  }, [loading, folderId]);

  const loadBin = useCallback(async () => {
    try {
      setBin((await api.navTrash()).items);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  async function remove(node: NavNode) {
    const what = isFolder(node.cardType) ? "папку со всем содержимым" : "карточку";
    if (!window.confirm(`Удалить ${what} «${node.name}»? Вернуть можно из корзины.`)) return;
    try {
      await api.navDelete(node.id);
      toast("Удалено — вернуть можно из корзины", "success");
      await load(folderId);
      if (bin !== null) await loadBin();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function restore(item: TrashItem) {
    try {
      await api.navRestore(item.id);
      toast(`«${item.name}» возвращена`, "success");
      await load(folderId);
      await loadBin();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function move(node: NavNode, parentId: number | null) {
    try {
      await api.navMove(node.id, parentId);
      toast(`«${node.name}» перемещена`, "success");
      await load(folderId);
    } catch (err) {
      setError(errorText(err));
    }
  }

  // «Выше»/«Ниже»: карточка меняется местами с соседней (sort_order).
  // Сначала мгновенно меняем местами в списке (как в пятнашках, без
  // перезагрузки и «мигания» сетки), потом сохраняем порядок на сервере;
  // при ошибке — откат к прежнему порядку.
  async function reorder(node: NavNode, direction: "up" | "down") {
    const idx = items.findIndex((it) => it.id === node.id);
    const swap = direction === "up" ? idx - 1 : idx + 1;
    if (idx < 0 || swap < 0 || swap >= items.length) return;
    const prev = items;
    const next = [...items];
    [next[idx], next[swap]] = [next[swap], next[idx]];
    setItems(next);
    try {
      await api.navReorder(node.id, direction);
    } catch (err) {
      setItems(prev);
      setError(errorText(err));
    }
  }

  function enter(node: NavNode) {
    setTrail((prev) => [...prev, { id: node.id, name: node.name, canEdit: node.canEdit }]);
  }

  function goUp() {
    setTrail((prev) => prev.slice(0, -1));
  }

  function openCard(node: NavNode) {
    if (isCard(node.cardType) && node.module) navigate(`/core/${node.module}/${node.id}`);
  }

  // Создавать можно: суперадмину — везде; пользователю — в своей личной папке
  // (её узлы принадлежат ему: canEdit). Гостю — нельзя.
  const canCreate =
    !isGuest && (isAdmin === true || (current ? current.canEdit : items.some((it) => it.canEdit)));

  return (
    <div className="page nav-page">
      <header className="page-head page-head--slim">
        {current ? <h1 className="page-title">{current.name}</h1> : null}
        <div className="page-head-actions">
          {canCreate ? (
            <Button variant="primary" size="sm" onClick={() => setCreating((v) => !v)}>
              <IconPlus size={15} /> {creating ? "Скрыть" : "Добавить"}
            </Button>
          ) : null}
          {!isGuest ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (bin === null) {
                  setBin([]);
                  void loadBin();
                } else {
                  setBin(null);
                }
              }}
            >
              <IconUndo size={15} /> <span className="hide-sm">Корзина</span>
            </Button>
          ) : null}
        </div>
      </header>

      {trail.length > 0 ? (
      <nav className="crumbs" aria-label="Путь">
        <button type="button" className="crumb" onClick={() => setTrail([])}>
          Навигатор
        </button>
        {trail.map((step, index) => (
          <span className="crumb-step" key={step.id}>
            <IconChevron size={12} className="faint" />
            {index === trail.length - 1 ? (
              <span className="crumb current">{step.name}</span>
            ) : (
              <button
                type="button"
                className="crumb"
                onClick={() => setTrail((prev) => prev.slice(0, index + 1))}
              >
                {step.name}
              </button>
            )}
          </span>
        ))}
      </nav>
      ) : null}

      {error ? (
        <div style={{ marginBottom: 14 }}>
          <Alert kind="error">{error}</Alert>
        </div>
      ) : null}

      {bin !== null && !isGuest ? (
        <TrashPanel items={bin} onRestore={restore} onClose={() => setBin(null)} />
      ) : null}

      {creating && canCreate ? (
        <CreateEntry
          modules={config?.modules ?? []}
          defaultModule={defaultModule}
          inFolder={current}
          onCancel={() => setCreating(false)}
          onCreated={async () => {
            setCreating(false);
            await load(folderId);
          }}
        />
      ) : null}

      <div className="nav-scroll">
        <div className={bin !== null ? "nav-trashed" : undefined}>
          {loading ? (
          <Card>
            <CardBody>
              <SkeletonRows rows={4} columns={3} />
            </CardBody>
          </Card>
        ) : items.length === 0 && trail.length === 0 ? (
          <Card>
            <CardBody>
              <Empty
                title={isGuest ? "Общих карточек пока нет" : "Пока пусто"}
                description={
                  isGuest
                    ? "Суперадмин ещё не открыл общие карточки."
                    : "Создайте папку для группировки или карточку, открывающую модуль."
                }
              />
            </CardBody>
          </Card>
        ) : (
          <div className="nav-grid">
            {trail.length > 0 ? (
              <button
                type="button"
                className="nav-card nav-card--up"
                onClick={goUp}
                title="На уровень выше"
              >
                <span className="nav-card-icon nav-card-icon--folder">
                  <IconUp size={18} />
                </span>
                <span className="nav-card-title">
                  <span className="nav-card-name">..</span>
                  <span className="nav-card-sub muted">
                    {current ? (parent ? `В папке «${parent.name}»` : "Каталог") : "Верхний уровень"}
                  </span>
                </span>
              </button>
            ) : null}
            {items.map((node, idx) => (
              <NavCard
                key={node.id}
                node={node}
                selected={menu?.node.id === node.id}
                onOpen={() => (isFolder(node.cardType) ? enter(node) : openCard(node))}
                onContext={(x, y) => setMenu({ node, x, y })}
                onUp={node.canEdit && idx > 0 ? () => void reorder(node, "up") : undefined}
                onDown={node.canEdit && idx < items.length - 1 ? () => void reorder(node, "down") : undefined}
              />
            ))}
            {trail.length > 0 && items.length === 0 ? (
              <div className="nav-grid-empty muted">
                Папка пуста — нажмите «Добавить», новый элемент попадёт именно в эту папку.
              </div>
            ) : null}
          </div>
          )}
        </div>
      </div>
      {menu ? (
        <NavToolbox
          node={menu.node}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onOpen={() => {
            if (isFolder(menu.node.cardType)) enter(menu.node);
            else openCard(menu.node);
            setMenu(null);
          }}
          onProps={() => {
            setPropsFor(menu.node);
            setMenu(null);
          }}
          onUp={
            menu.node.canEdit && items.findIndex((it) => it.id === menu.node.id) > 0
              ? () => {
                  const node = menu.node;
                  setMenu(null);
                  void reorder(node, "up");
                }
              : null
          }
          onDown={
            menu.node.canEdit &&
            items.findIndex((it) => it.id === menu.node.id) >= 0 &&
            items.findIndex((it) => it.id === menu.node.id) < items.length - 1
              ? () => {
                  const node = menu.node;
                  setMenu(null);
                  void reorder(node, "down");
                }
              : null
          }
          onMove={() => {
            setMoveFor(menu.node);
            setMenu(null);
          }}
          onDomain={() => {
            setDomainFor(menu.node);
            setMenu(null);
          }}
          onDelete={() => {
            const node = menu.node;
            setMenu(null);
            void remove(node);
          }}
        />
      ) : null}
      {propsFor ? (
        <NavPropsDialog
          node={propsFor}
          onClose={() => setPropsFor(null)}
          onSaved={() => {
            const n = propsFor;
            setPropsFor(null);
            toast("Свойства сохранены", "success");
            void load(folderId);
            if (n.module === "catalog") {
              // каталог мог измениться: перечитаем экран каталога
              window.dispatchEvent(new Event("neurocad:catalog-changed"));
            }
          }}
        />
      ) : null}
      {moveFor ? (
        <MoveDialog
          node={moveFor}
          onClose={() => setMoveFor(null)}
          onMove={async (parentId) => {
            const node = moveFor;
            setMoveFor(null);
            await move(node, parentId);
          }}
        />
      ) : null}
      {domainFor ? (
        <DomainDialog
          node={domainFor}
          onClose={() => setDomainFor(null)}
          onSaved={() => void load(folderId)}
        />
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- domain */


function DomainDialog({
  node,
  onClose,
  onSaved,
}: {
  node: NavNode;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [value, setValue] = useState(node.domain ?? "");
  const [info, setInfo] = useState<NavDomainInfo | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const run = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    setError("");
    try {
      const result = (await fn()) as NavDomainInfo;
      if (result && typeof result === "object") setInfo(result);
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  };

  const dns = info?.dns ?? info?.expected ?? (info?.domain ? undefined : undefined);
  const backdrop = useBackdropClose(onClose);
  return (
    <div className="modal-backdrop" {...backdrop}>
      <div className="card card-pad modal-card" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>Домен ветки «{node.name}»</h3>
        <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
          Домен 2-го/3-го уровня открывает эту ветку как отдельный сайт (через Caddy).
          Владение подтверждается TXT-записью.
        </p>
        <Field label="Домен">
          <input
            className="input"
            placeholder="sales.example.ru"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </Field>
        <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          <Button
            variant="primary"
            size="sm"
            disabled={!value.trim() || busy !== ""}
            onClick={() => void run("set", () => api.navDomainSet(node.id, value.trim()))}
          >
            {busy === "set" ? "Сохраняю…" : "Привязать"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={!node.domain || busy !== ""}
            onClick={() => void run("check", () => api.navDomainCheck(node.id))}
          >
            {busy === "check" ? "Проверяю…" : "Проверить DNS"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={!node.domain || busy !== ""}
            onClick={() => void run("caddy", () => api.navDomainCaddy(node.id))}
          >
            Обновить Caddy
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={!node.domain || busy !== ""}
            onClick={() => void run("clear", () => api.navDomainClear(node.id))}
          >
            Отвязать
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Закрыть
          </Button>
        </div>
        {error ? (
          <div style={{ marginTop: 10 }}>
            <Alert kind="error">{error}</Alert>
          </div>
        ) : null}
        {dns ? (
          <div style={{ marginTop: 12, fontSize: 13 }}>
            <div>
              Заведите TXT-запись: <code>{dns.name}</code> = <code>{dns.value}</code>
            </div>
          </div>
        ) : null}
        {info?.status ? (
          <div style={{ marginTop: 8 }}>
            Статус: <Badge kind={info.status === "verified" ? "ok" : "warn"}>{info.status}</Badge>
          </div>
        ) : null}
        {info?.found?.length ? (
          <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
            Найдено TXT: {info.found.join(", ")}
          </div>
        ) : null}
        {info?.caddy ? (
          <pre style={{ fontSize: 11, whiteSpace: "pre-wrap", marginTop: 8 }}>
            {JSON.stringify(info.caddy, null, 2)}
          </pre>
        ) : null}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- cards */

/** Карточка элемента навигатора (папка или карточка-модуль).
 *  Левый клик — открыть (папка — войти, карточка — запустить).
 *  Правый клик — выделить карточку и показать toolbox (меню действий). */
function NavCard({
  node,
  selected,
  onOpen,
  onContext,
  onUp,
  onDown,
}: {
  node: NavNode;
  selected: boolean;
  onOpen: () => void;
  onContext: (x: number, y: number) => void;
  onUp?: () => void;
  onDown?: () => void;
}) {
  const folder = isFolder(node.cardType);
  const kids = node.children?.length ?? 0;
  return (
    <div
      role="button"
      tabIndex={0}
      className={`nav-card${folder ? " nav-card--folder" : " nav-card--item"}${selected ? " is-selected" : ""}`}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContext(e.clientX, e.clientY);
      }}
      title={folder ? "Открыть папку" : "Открыть карточку"}
    >
      <span className={`nav-card-icon nav-card-icon--${node.cardType === "folder" ? "folder" : "card"}`}>
        {folder ? <IconFolder size={18} /> : <IconSettings size={18} />}
      </span>
      <span className="nav-card-title">
        <span className="nav-card-name">
          {node.name}
          {node.domain ? (
            <Badge kind={node.domainStatus === "verified" ? "ok" : "warn"}>{node.domain}</Badge>
          ) : null}
        </span>
        <span className="nav-card-sub muted">
          {folder ? (kids ? `Внутри: ${kids}` : "Пусто") : `Карточка · ${node.module ?? "—"}`}
        </span>
        {node.description ? <span className="nav-card-desc faint">{node.description}</span> : null}
      </span>
      {onUp || onDown ? (
        <span className="nav-card-move" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="nav-card-move-btn"
            title="Переставить влево"
            aria-label="Переставить влево"
            disabled={!onUp}
            onClick={onUp}
          >
            <IconChevron size={12} className="nav-card-move-left" />
          </button>
          <button
            type="button"
            className="nav-card-move-btn"
            title="Переставить вправо"
            aria-label="Переставить вправо"
            disabled={!onDown}
            onClick={onDown}
          >
            <IconChevron size={12} />
          </button>
        </span>
      ) : null}
    </div>
  );
}

/** Toolbox — меню действий для выделенной правым кликом карточки. */
function NavToolbox({
  node,
  x,
  y,
  onClose,
  onOpen,
  onProps,
  onUp,
  onDown,
  onMove,
  onDomain,
  onDelete,
}: {
  node: NavNode;
  x: number;
  y: number;
  onClose: () => void;
  onOpen: () => void;
  onProps: () => void;
  onUp: (() => void) | null;
  onDown: (() => void) | null;
  onMove: () => void;
  onDomain: () => void;
  onDelete: () => void;
}) {
  const folder = isFolder(node.cardType);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // не вылезать за правый/нижний край окна
  const left = Math.max(8, Math.min(x, (typeof window !== "undefined" ? window.innerWidth : 1024) - 220));
  const top = Math.max(8, Math.min(y, (typeof window !== "undefined" ? window.innerHeight : 768) - 220));
  return (
    <div ref={ref} className="nav-toolbox" style={{ left, top }} role="menu" aria-label="Действия">
      <div className="nav-toolbox-title" title={node.name}>
        {node.name}
      </div>
      <button type="button" className="nav-toolbox-item" role="menuitem" onClick={onOpen} disabled={!folder && !node.module}>
        {folder ? "Открыть папку" : "Запустить карточку"}
      </button>
      {node.canEdit ? (
        <button type="button" className="nav-toolbox-item" role="menuitem" onClick={onProps}>
          Свойства…
        </button>
      ) : null}
      {onUp || onDown ? (
        <>
          <button
            type="button"
            className="nav-toolbox-item"
            role="menuitem"
            disabled={!onUp}
            onClick={() => onUp?.()}
          >
            Переставить влево
          </button>
          <button
            type="button"
            className="nav-toolbox-item"
            role="menuitem"
            disabled={!onDown}
            onClick={() => onDown?.()}
          >
            Переставить вправо
          </button>
        </>
      ) : null}
      {node.canEdit ? (
        <button type="button" className="nav-toolbox-item" role="menuitem" onClick={onMove}>
          Переместить…
        </button>
      ) : null}
      {node.canEdit ? (
        <button type="button" className="nav-toolbox-item" role="menuitem" onClick={onDomain}>
          Домен ветки…
        </button>
      ) : null}
      {node.canEdit ? (
        <button
          type="button"
          className="nav-toolbox-item nav-toolbox-item--danger"
          role="menuitem"
          onClick={onDelete}
        >
          Удалить
        </button>
      ) : null}
      {!node.canEdit && !folder ? (
        <div className="nav-toolbox-note muted">Только просмотр</div>
      ) : null}
    </div>
  );
}

/** Модалка «Переместить» из toolbox. */
function MoveDialog({
  node,
  onClose,
  onMove,
}: {
  node: NavNode;
  onClose: () => void;
  onMove: (parentId: number | null) => void | Promise<void>;
}) {
  const backdrop = useBackdropClose(onClose);
  return (
    <div className="modal-backdrop" {...backdrop}>
      <div className="card card-pad modal-card" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>Переместить «{node.name}»</h3>
        <MoveSelect node={node} onCancel={onClose} onMove={(parentId) => void onMove(parentId)} />
      </div>
    </div>
  );
}

function MoveSelect({
  node,
  onMove,
  onCancel,
}: {
  node: NavNode;
  onMove: (parentId: number | null) => void;
  onCancel: () => void;
}) {
  const [folders, setFolders] = useState<NavFolder[] | null>(null);
  const [target, setTarget] = useState<string>(node.parentId ? String(node.parentId) : "root");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .navFolders(node.id)
      .then((rows) => {
        if (alive) setFolders(rows);
      })
      .catch((err) => {
        if (alive) setError(errorText(err));
      });
    return () => {
      alive = false;
    };
  }, [node.id]);

  if (error) return <Alert kind="error">{error}</Alert>;

  return (
    <span className="row">
      <select
        className="select"
        value={target}
        disabled={folders === null}
        onChange={(e) => setTarget(e.target.value)}
        aria-label="Куда переместить"
      >
        <option value="root">— Верхний уровень —</option>
        {(folders ?? []).map((f) => (
          <option key={f.id} value={String(f.id)}>
            {"\u00A0".repeat(f.depth * 3)}
            {f.depth ? "└ " : ""}
            {f.name}
          </option>
        ))}
      </select>
      <Button size="sm" variant="primary" onClick={() => onMove(target === "root" ? null : Number(target))}>
        ОК
      </Button>
      <Button size="sm" variant="ghost" onClick={onCancel}>
        Отмена
      </Button>
    </span>
  );
}

/* --------------------------------------------------------- create form */

function CreateEntry({
  modules,
  defaultModule,
  inFolder,
  onCancel,
  onCreated,
}: {
  modules: { name: string; title: string }[];
  defaultModule?: string | null;
  inFolder: Crumb | null;
  onCancel: () => void;
  onCreated: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [cardType, setCardType] = useState<NavCardType>("card");
  const [module, setModule] = useState<string>(
    defaultModule && modules.some((m) => m.name === defaultModule) ? defaultModule : (modules[0]?.name ?? ""),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.navCreate({
        name: name.trim(),
        cardType,
        module: cardType === "card" ? module : null,
        parentId: inFolder ? inFolder.id : null,
      });
      await onCreated();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="settings-card nav-create">
      <CardHeader
        title={inFolder ? `Добавить внутрь «${inFolder.name}»` : "Добавить в каталог"}
        aside={
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Отмена
          </Button>
        }
      />
      <CardBody>
        <form className="form" onSubmit={submit}>
          {error ? <Alert kind="error">{error}</Alert> : null}
          <Field label="Название" htmlFor="nav-name">
            <input
              id="nav-name"
              className="input"
              value={name}
              autoFocus
              placeholder={cardType === "folder" ? "Например, «Бэкапы»" : "Например, «Часы Бэкапов»"}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </Field>
          <Field label="Тип" htmlFor="nav-type">
            <select
              id="nav-type"
              className="select"
              value={cardType}
              onChange={(e) => setCardType(e.target.value as NavCardType)}
            >
              <option value="card">Карточка — открывает модуль</option>
              <option value="folder">Папка — группирует карточки</option>
            </select>
          </Field>
          {cardType === "card" ? (
            <Field
              label="Модуль"
              htmlFor="nav-module"
              hint={modules.length ? undefined : "Нет доступных модулей — обратитесь к суперадмину"}
            >
              <select
                id="nav-module"
                className="select"
                value={module}
                onChange={(e) => setModule(e.target.value)}
                disabled={modules.length === 0}
              >
                {modules.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.title} ({m.name})
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          <div className="row">
            <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>
              Создать
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

/* --------------------------------------------------------------- trash */

function TrashPanel({
  items,
  onRestore,
  onClose,
}: {
  items: TrashItem[];
  onRestore: (item: TrashItem) => Promise<void>;
  onClose: () => void;
}) {
  const backdrop = useBackdropClose(onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" {...backdrop}>
      <div
        className="card nav-trash-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Корзина"
        onClick={(e) => e.stopPropagation()}
      >
        <CardHeader
          title={`Корзина${items.length ? ` · ${items.length}` : ""}`}
          aside={
            <Button variant="ghost" size="sm" onClick={onClose}>
              Закрыть
            </Button>
          }
        />
        {/* список прокручивается вертикально, если не помещается в окно */}
        <div className="nav-trash-list">
          {items.length === 0 ? (
            <Empty title="Корзина пуста" description="Удалённые папки и карточки появятся здесь — их можно вернуть." />
          ) : (
            items.map((item) => (
              <div className="linked-row" key={item.id}>
                <span className={`nav-card-icon nav-card-icon--${item.cardType}`}>
                  {isFolder(item.cardType) ? <IconFolder size={14} /> : <IconCard size={14} />}
                </span>
                <div className="linked-text">
                  <div>{item.name}</div>
                  <div className="faint">
                    {item.parentName ? `В папке «${item.parentName}»` : "Верхний уровень"}
                    {item.restorable ? "" : " · сначала восстановите папку, в которой он лежал"}
                  </div>
                </div>
                <Button size="sm" disabled={!item.restorable} onClick={() => void onRestore(item)}>
                  <IconUndo size={14} /> Вернуть
                </Button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
