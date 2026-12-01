// The catalogue of navigation cards — the panel every user sees first.
//
// Personal space = the user's own tree (editable by the owner only).
// Shared space  = subtrees a superadmin marked as common: visible to everyone
// whose role may read the module, read-only for any visitor.
// A guest sees only the shared space and gets no switch at all.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { api } from "@/lib/api";
import type { NavCardType, NavNode, NavSpace, TrashItem } from "@/lib/api";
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
import { IconLink, IconPlus, IconRefresh, IconSettings, IconTrash, IconUndo } from "@/components/icons";
import { SkeletonRows } from "@/components/Skeleton";
import { errorText } from "@/lib/hooks";

const SPACE_LABEL: Record<NavSpace, string> = {
  personal: "Личное пространство",
  shared: "Общее пространство",
};

export function NavCatalogPage() {
  const { config, isAdmin } = useAuth();
  const toast = useToast();
  const [space, setSpace] = useState<NavSpace>("personal");
  const [items, setItems] = useState<NavNode[]>([]);
  const [spaces, setSpaces] = useState<NavSpace[]>(["personal", "shared"]);
  const [isGuest, setIsGuest] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [bin, setBin] = useState<TrashItem[] | null>(null);

  const load = useCallback(async (wanted: NavSpace) => {
    setLoading(true);
    setError(null);
    try {
      const tree = await api.navTree(wanted);
      setItems(tree.items);
      setSpaces(tree.spaces);
      setIsGuest(tree.isGuest);
      setSpace(tree.space);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(space);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the space changes
  }, [space, load]);

  const loadBin = useCallback(async () => {
    try {
      setBin((await api.navTrash()).items);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  async function remove(node: NavNode) {
    if (!window.confirm(`Удалить карточку «${node.name}»? Её можно будет восстановить.`)) return;
    try {
      await api.navDelete(node.id);
      toast("Карточка удалена — вернуть можно из корзины", "success");
      await load(space);
      if (bin !== null) await loadBin();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function restore(item: TrashItem) {
    try {
      await api.navRestore(item.id);
      toast(`«${item.name}» возвращена`, "success");
      await load(space);
      await loadBin();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const personalEmpty = useMemo(
    () => !loading && items.length === 0 && space === "personal",
    [loading, items.length, space],
  );

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Каталог</h1>
          <p className="muted page-sub">
            {isGuest
              ? "Общее пространство: карточки доступны только для просмотра."
              : "Карточки открывают интерфейс модуля. Общие карточки доступны только для просмотра."}
          </p>
        </div>
        <div className="page-head-actions">
          {space === "personal" ? (
            <Button variant="primary" onClick={() => setCreating((v) => !v)}>
              <IconPlus size={15} /> Карточка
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
          <Button
            variant="ghost"
            size="sm"
            className="btn-icon"
            onClick={() => void load(space)}
            title="Обновить"
            aria-label="Обновить"
          >
            <IconRefresh size={15} />
          </Button>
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
              onClick={() => setSpace(option)}
            >
              {SPACE_LABEL[option]}
              {option === "shared" ? <Badge kind="accent">общее</Badge> : null}
            </button>
          ))}
        </div>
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
        <CreateCard
          modules={config?.modules ?? []}
          onCancel={() => setCreating(false)}
          onCreated={async () => {
            setCreating(false);
            await load(space);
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
      ) : items.length === 0 ? (
        <Card>
          <CardBody>
            <Empty
              title={
                personalEmpty
                  ? "Пока нет своих карточек"
                  : isGuest
                    ? "Общих карточек пока нет"
                    : "В общем пространстве пусто"
              }
              description={
                personalEmpty
                  ? "Создайте карточку: она откроет интерфейс модуля (или будет просто ссылкой)."
                  : isAdmin
                    ? "Отметьте корневую карточку как общую — её увидят все, кому роль разрешает модуль."
                    : "Суперадмин ещё не открыл общие карточки."
              }
            />
          </CardBody>
        </Card>
      ) : (
        <div className="nav-grid">
          {items.map((node) => (
            <NavCard
              key={node.id}
              node={node}
              canShare={isAdmin === true}
              onDelete={() => void remove(node)}
              onShare={async (shared) => {
                try {
                  await api.navShare(node.id, shared);
                  toast(shared ? "Ветка стала общей" : "Ветка снова личная", "success");
                  await load(space);
                } catch (err) {
                  setError(errorText(err));
                }
              }}
            />
          ))}
        </div>
      )}
      </div>
    </div>
  );
}

function NavCard({
  node,
  canShare,
  onDelete,
  onShare,
}: {
  node: NavNode;
  canShare: boolean;
  onDelete: () => void;
  onShare: (shared: boolean) => void;
}) {
  const navigate = useNavigate();

  function open() {
    if (node.cardType === "module" && node.module) {
      navigate(`/core/${node.module}/${node.id}`);
    }
  }

  const opens = node.cardType === "module" && Boolean(node.module);

  return (
    <div
      className={`nav-card${node.canEdit ? "" : " nav-card--readonly"}${opens ? " nav-card--opens" : ""}`}
      data-nav-id={node.id}
      role={opens ? "button" : undefined}
      tabIndex={opens ? 0 : undefined}
      onClick={opens ? open : undefined}
      onKeyDown={
        opens
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                open();
              }
            }
          : undefined
      }
    >
      <div className="nav-card-head">
        <span className={`nav-card-icon nav-card-icon--${node.cardType}`}>
          {node.cardType === "module" ? <IconSettings size={16} /> : <IconLink size={16} />}
        </span>
        <div className="nav-card-title">
          <div className="nav-card-name">{node.name}</div>
          <div className="faint nav-card-meta">
            {node.cardType === "module" ? `модуль ${node.module}` : "ссылка"}
            {node.isShared ? " · общая ветка" : ""}
          </div>
        </div>
        {!node.canEdit ? <Badge kind="default">просмотр</Badge> : null}
      </div>

      {node.description ? <p className="nav-card-desc">{node.description}</p> : null}

      {node.children && node.children.length ? (
        <ul className="nav-children">
          {node.children.map((kid) => (
            <li key={kid.id}>
              <button
                type="button"
                className="nav-child"
                disabled={!(kid.cardType === "module" && kid.module)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (kid.cardType === "module" && kid.module) {
                    navigate(`/core/${kid.module}/${kid.id}`);
                  }
                }}
              >
                <IconLink size={13} />
                <span className="nav-child-name">{kid.name}</span>
                {kid.cardType === "module" && kid.module ? (
                  <span className="faint nav-child-meta">{kid.module}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="nav-card-actions" onClick={(e) => e.stopPropagation()}>
        {node.cardType === "module" ? (
          node.canEdit ? (
            <Button size="sm" variant="primary" onClick={open}>
              Открыть
            </Button>
          ) : null
        ) : (
          <span className="faint" style={{ fontSize: 12 }}>
            карточка-ссылка
          </span>
        )}
        {canShare ? (
          <Button size="sm" variant="ghost" onClick={() => onShare(!node.isShared)}>
            {node.isShared ? "Сделать личной" : "Сделать общей"}
          </Button>
        ) : null}
        {node.canEdit ? (
          <Button size="sm" variant="danger" className="btn-icon" onClick={onDelete} title="Удалить" aria-label="Удалить">
            <IconTrash size={14} />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function CreateCard({
  modules,
  onCancel,
  onCreated,
}: {
  modules: { name: string; title: string }[];
  onCancel: () => void;
  onCreated: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [cardType, setCardType] = useState<NavCardType>("module");
  const [module, setModule] = useState<string>(modules[0]?.name ?? "");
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
        module: cardType === "module" ? module : null,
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
      <CardBody>
        <form className="form" onSubmit={submit}>
          {error ? <Alert kind="error">{error}</Alert> : null}
          <Field label="Название" htmlFor="nav-name">
            <input
              id="nav-name"
              className="input"
              value={name}
              autoFocus
              placeholder="Например, «Бэкапы»"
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
              <option value="module">Модуль</option>
              <option value="link">Ссылка</option>
            </select>
          </Field>
          {cardType === "module" ? (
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
            <Button type="button" variant="ghost" onClick={onCancel}>
              Отмена
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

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
          <Empty title="Корзина пуста" description="Удалённые карточки появятся здесь и их можно вернуть." />
        ) : (
          items.map((item) => (
            <div className="linked-row" key={item.id}>
              <span className="nav-card-icon nav-card-icon--link">
                <IconLink size={14} />
              </span>
              <div className="linked-text">
                <div>{item.name}</div>
                <div className="faint">
                  {item.parentName ? `в «${item.parentName}»` : "верхний уровень"}
                  {item.restorable ? "" : " · сначала восстановите родителя"}
                </div>
              </div>
              <Button
                size="sm"
                disabled={!item.restorable}
                onClick={() => void onRestore(item)}
              >
                <IconUndo size={14} /> Вернуть
              </Button>
            </div>
          ))
        )}
      </CardBody>
    </Card>
  );
}
