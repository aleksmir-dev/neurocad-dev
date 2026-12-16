// neurocad_dev/front/src/pages/NavCatalogPage.tsx

// The navigator works like a file manager: one folder's contents at a time,
// and you step into folders. Two kinds of entries exist:
//
//   • Папка     — a node you step into; it holds other entries and opens nothing;
//   • Карточка  — a leaf; it opens the interface of its module.
//
// ".." is always the first row: it leaves the folder you are in.
//
// Personal space = the user's own tree (editable by the owner only).
// Shared space  = subtrees a superadmin marked as common: visible to everyone
// whose role may read the module, read-only for any visitor.
// A guest sees only the shared space and gets no switch at all.
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { api, isCard, isFolder } from "@/lib/api";
import type { NavCardType, NavDomainInfo, NavFolder, NavNode, NavSpace, TrashItem } from "@/lib/api";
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
import { errorText } from "@/lib/hooks";
import { useStatusLine } from "@/lib/status";

const SPACE_LABEL: Record<NavSpace, string> = {
  personal: "Личное пространство",
  shared: "Общее пространство",
};

interface Crumb {
  id: number;
  name: string;
}

export function NavCatalogPage() {
  const { config, isAdmin } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  /** folders opened so far, top level first */
  const [trail, setTrail] = useState<Crumb[]>([]);
  const [space, setSpace] = useState<NavSpace>("personal");
  const [items, setItems] = useState<NavNode[]>([]);
  const [spaces, setSpaces] = useState<NavSpace[]>(["personal", "shared"]);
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

  const current = trail.length ? trail[trail.length - 1] : null;
  const parent = trail.length > 1 ? trail[trail.length - 2] : null;
  const folderId = current?.id ?? null;

  // Строка контекста в статусбаре (VS Code): пространство, права, содержимое.
  useStatusLine(
    isGuest
      ? `Общее пространство · Только просмотр · ${items.length} на уровне`
      : `${SPACE_LABEL[space]} · ${current ? `Папка «${current.name}»` : "Верхний уровень"} · ${items.length} внутри`,
  );

  const skipLanding = new URLSearchParams(location.search).get("nav") === "1";
  const load = useCallback(async (wanted: NavSpace, folder: number | null) => {
    setLoading(true);
    setError(null);
    try {
      if (folder !== null) {
        const node = await api.navNode(folder);
        setItems(node.children ?? []);
        setTrail((node.path ?? [{ id: node.id, name: node.name }]).map((p) => ({ id: p.id, name: p.name })));
        return;
      }
      const tree = await api.navTree(wanted);
      // домен экземпляра webapp: на "/" открываем стартовую карточку (если задана).
      // Пункт меню «Навигатор» ведёт на /?nav=1 — там стартовую карточку НЕ открываем:
      // пользователь явно попросил дерево навигатора.
      if (!skipLanding && tree.landingNavId && tree.landingModule) {
        navigate(`/core/${tree.landingModule}/${tree.landingNavId}`, { replace: true });
        return;
      }
      setItems(tree.items);
      setSpaces(tree.spaces);
      setIsGuest(tree.isGuest);
      setSpace(tree.space);
      setTrail([]);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [skipLanding, navigate]);

  useEffect(() => {
    void load(space, folderId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only on space / folder
  }, [space, folderId, load]);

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
      await load(space, folderId);
      if (bin !== null) await loadBin();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function restore(item: TrashItem) {
    try {
      await api.navRestore(item.id);
      toast(`«${item.name}» возвращена`, "success");
      await load(space, folderId);
      await loadBin();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function move(node: NavNode, parentId: number | null) {
    try {
      await api.navMove(node.id, parentId);
      toast(`«${node.name}» перемещена`, "success");
      await load(space, folderId);
    } catch (err) {
      setError(errorText(err));
    }
  }

  function enter(node: NavNode) {
    setTrail((prev) => [...prev, { id: node.id, name: node.name }]);
  }

  function goUp() {
    setTrail((prev) => prev.slice(0, -1));
  }

  function openCard(node: NavNode) {
    if (isCard(node.cardType) && node.module) navigate(`/core/${node.module}/${node.id}`);
  }

  return (
    <div className="page">
      <header className="page-head page-head--slim">
        {current ? <h1 className="page-title">{current.name}</h1> : null}
        <div className="page-head-actions">
          {space === "personal" ? (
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

      {/* A guest has no switch: nothing to choose between. */}
      {spaces.length > 1 ? (
        <div className="segmented" role="tablist" aria-label="Пространство">
          {spaces.map((option) => (
            <button
              key={option}
              type="button"
              role="tab"
              aria-selected={space === option}
              className={`segmented-item${space === option ? " active" : ""}`}
              onClick={() => {
                setTrail([]);
                setSpace(option);
              }}
            >
              {SPACE_LABEL[option]}
              {option === "shared" ? <Badge kind="accent">общее</Badge> : null}
            </button>
          ))}
        </div>
      ) : null}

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

      {creating && space === "personal" ? (
        <CreateEntry
          modules={config?.modules ?? []}
          defaultModule={defaultModule}
          inFolder={current}
          onCancel={() => setCreating(false)}
          onCreated={async () => {
            setCreating(false);
            await load(space, folderId);
          }}
        />
      ) : null}

      <div className={bin !== null ? "nav-trashed" : undefined}>
        {loading ? (
          <Card>
            <CardBody>
              <SkeletonRows rows={4} columns={3} />
            </CardBody>
          </Card>
        ) : (
          <div className="table-wrap">
            <table className="table nav-table">
              <tbody>
                {/* ".." is always the first row: it leaves the current folder */}
                <tr className="nav-up" role="button" tabIndex={0} onClick={goUp}>
                  <td className="nowrap">
                    <span className="nav-card-icon nav-card-icon--folder">
                      <IconUp size={16} />
                    </span>
                    <span className="nav-name">..</span>
                  </td>
                  <td className="muted">
                    {current ? (parent ? `В папке «${parent.name}»` : "Каталог") : "Верхний уровень"}
                  </td>
                  <td colSpan={2} />
                  <td className="nowrap" style={{ textAlign: "right" }}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="btn-icon"
                      onClick={(e: React.MouseEvent) => {
                        e.stopPropagation();
                        void load(space, folderId);
                      }}
                      title="Обновить"
                      aria-label="Обновить"
                    >
                      <IconRefresh size={15} />
                    </Button>
                  </td>
                </tr>

                {items.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ padding: 0, border: 0 }}>
                      <Empty
                        title={current ? "Папка пуста" : isGuest ? "Общих карточек пока нет" : "Пока пусто"}
                        description={
                          current
                            ? "Нажмите «Добавить» — новый элемент попадёт именно в эту папку."
                            : isGuest
                              ? "Суперадмин ещё не открыл общие карточки."
                              : "Создайте папку для группировки или карточку, открывающую модуль."
                        }
                      />
                    </td>
                  </tr>
                ) : null}

                {items.map((node) => (
                  <NavRow
                    key={node.id}
                    node={node}
                    onInto={() => enter(node)}
                    onOpen={() => openCard(node)}
                    onDelete={() => void remove(node)}
                    onMove={(parentId) => void move(node, parentId)}
                    onDomain={() => setDomainFor(node)}
                    onShare={
                      isAdmin === true && !node.parentId
                        ? async (shared) => {
                            try {
                              await api.navShare(node.id, shared);
                              toast(shared ? "Ветка стала общей" : "Ветка снова личная", "success");
                              await load(space, folderId);
                            } catch (err) {
                              setError(errorText(err));
                            }
                          }
                        : null
                    }
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {domainFor ? (
        <DomainDialog
          node={domainFor}
          onClose={() => setDomainFor(null)}
          onSaved={() => void load(space, folderId)}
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
  return (
    <div className="modal-backdrop" onClick={onClose}>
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

/* ---------------------------------------------------------------- rows */

function NavRow({
  node,
  onInto,
  onOpen,
  onDelete,
  onMove,
  onShare,
  onDomain,
}: {
  node: NavNode;
  onInto: () => void;
  onOpen: () => void;
  onDelete: () => void;
  onMove: (parentId: number | null) => void;
  onShare: ((shared: boolean) => void) | null;
  onDomain?: (() => void) | null;
}) {
  const folder = isFolder(node.cardType);
  const kids = node.children?.length ?? 0;
  const [moving, setMoving] = useState(false);

  return (
    <tr className={folder ? "nav-row--folder" : "nav-row--card"}>
      <td className="nowrap" onDoubleClick={folder ? onInto : onOpen}>
        <span className={`nav-card-icon nav-card-icon--${node.cardType}`}>
          {folder ? <IconFolder size={16} /> : <IconSettings size={16} />}
        </span>
        <span className="nav-name">{node.name}</span>
        {node.isShared ? (
          <span style={{ marginLeft: 8 }}>
            <Badge kind="accent">общая</Badge>
          </span>
        ) : null}
        {node.domain ? (
          <span style={{ marginLeft: 8 }} title={node.domainStatus ?? ""}>
            <Badge kind={node.domainStatus === "verified" ? "ok" : "warn"}>
              {node.domain}
            </Badge>
          </span>
        ) : null}
      </td>
      <td className="muted">
        {folder ? (kids ? `${kids} внутри` : "пусто") : `карточка · ${node.module ?? "—"}`}
        {node.description ? <span className="faint"> · {node.description}</span> : null}
      </td>
      <td className="nowrap">
        {node.canEdit ? (
          moving ? (
            <MoveSelect
              node={node}
              onCancel={() => setMoving(false)}
              onMove={(parentId) => {
                setMoving(false);
                onMove(parentId);
              }}
            />
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setMoving(true)}>
              Переместить
            </Button>
          )
        ) : (
          <Badge kind="default">просмотр</Badge>
        )}
      </td>
      <td className="nowrap">
        {onShare ? (
          <Button size="sm" variant="ghost" onClick={() => onShare(!node.isShared)}>
            {node.isShared ? "Сделать личной" : "Сделать общей"}
          </Button>
        ) : null}
      </td>
      <td className="actions-cell">
        {folder ? (
          <Button size="sm" variant="primary" onClick={onInto}>
            Открыть
          </Button>
        ) : (
          <Button size="sm" variant="primary" onClick={onOpen} disabled={!node.module}>
            Запустить
          </Button>
        )}
        {onDomain && node.canEdit ? (
          <Button size="sm" variant="ghost" onClick={onDomain} title="Домен ветки">
            Домен
          </Button>
        ) : null}
        {node.canEdit ? (
          <Button
            size="sm"
            variant="danger"
            className="btn-icon"
            onClick={onDelete}
            title="Удалить"
            aria-label="Удалить"
          >
            <IconTrash size={14} />
          </Button>
        ) : null}
      </td>
    </tr>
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
  return (
    <Card className="nav-create">
      <CardHeader
        title={`Корзина${items.length ? ` · ${items.length}` : ""}`}
        aside={
          <Button variant="ghost" size="sm" onClick={onClose}>
            Скрыть
          </Button>
        }
      />
      <CardBody className="stack-sm">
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
      </CardBody>
    </Card>
  );
}
