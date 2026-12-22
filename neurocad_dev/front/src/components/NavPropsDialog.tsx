// neurocad_dev/front/src/components/NavPropsDialog.tsx
//
// «Свойства» экземпляра (карточки навигатора): название, описание, порядок,
// кастомный URL (slug). Для экземпляра модуля «Каталог страниц» — ещё и
// состав каталога: какие страницы блога показывать и в каком порядке,
// какая страница по умолчанию.

import { useCallback, useEffect, useMemo, useState } from "react";

import { api, type NavNode } from "@/lib/api";
import { Alert, Button, Field, useBackdropClose } from "@/components/ui";
import { errorText } from "@/lib/hooks";
import { flattenCatalog, type CatalogBranch } from "@/lib/catalog";
import { IconUp, IconChevron, IconX } from "@/components/icons";

/** Все карточки блога (рекурсивно) из дерева навигатора. */
function blogCards(items: NavNode[]): NavNode[] {
  const out: NavNode[] = [];
  const walk = (list: NavNode[]) => {
    for (const n of list) {
      if (n.module === "blog" && n.cardType === "card") out.push(n);
      if (n.children?.length) walk(n.children);
    }
  };
  walk(items);
  return out;
}

export function NavPropsDialog({
  node,
  onClose,
  onSaved,
}: {
  node: NavNode;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(node.name);
  const [description, setDescription] = useState(node.description ?? "");
  const [sortOrder, setSortOrder] = useState(String(node.sortOrder ?? 0));
  const [slug, setSlug] = useState(node.slug ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const isCatalog = node.module === "catalog";
  // «Страничный режим» — свойство экземпляра каталога (config.paged): каталог
  // показывается списком статей — карточки с обложками, поиск, пагинация.
  const [paged, setPaged] = useState(Boolean((node.config as { paged?: boolean } | undefined)?.paged));
  const backdrop = useBackdropClose(onClose);

  // --- каталог страниц: состав и порядок ---
  const [catalogItems, setCatalogItems] = useState<CatalogBranch[] | null>(null);
  const [defaultPage, setDefaultPage] = useState<number | null>(null);
  const [availCards, setAvailCards] = useState<NavNode[]>([]);
  const [toAdd, setToAdd] = useState("");

  useEffect(() => {
    if (!isCatalog) return;
    let alive = true;
    api
      .catalogTree(node.id)
      .then((res) => {
        if (!alive) return;
        const flat = flattenCatalog(res.tree?.items ?? []).map((b) => ({
          title: b.title,
          navId: b.navId,
        }));
        setCatalogItems(flat);
        setDefaultPage(res.defaultNavId ?? null);
      })
      .catch((err) => {
        if (alive) setError(errorText(err));
      });
    api
      .navTree("personal")
      .then((tree) => {
        if (alive) setAvailCards(blogCards(tree.items ?? []));
      })
      .catch(() => {
        /* список кандидатов необязателен */
      });
    return () => {
      alive = false;
    };
  }, [isCatalog, node.id]);

  const inTree = useMemo(
    () => new Set((catalogItems ?? []).map((b) => b.navId).filter(Boolean) as number[]),
    [catalogItems],
  );
  const candidates = useMemo(
    () => availCards.filter((c) => !inTree.has(c.id)),
    [availCards, inTree],
  );

  const moveItem = useCallback((index: number, dir: -1 | 1) => {
    setCatalogItems((prev) => {
      if (!prev) return prev;
      const next = [...prev];
      const j = index + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[index], next[j]] = [next[j], next[index]];
      return next;
    });
  }, []);

  const removeItem = useCallback((index: number) => {
    setCatalogItems((prev) => (prev ? prev.filter((_, i) => i !== index) : prev));
  }, []);

  const addItem = useCallback(() => {
    const id = Number(toAdd);
    if (!id) return;
    const card = availCards.find((c) => c.id === id);
    if (!card) return;
    setCatalogItems((prev) => [...(prev ?? []), { title: card.name, navId: card.id }]);
    setToAdd("");
  }, [toAdd, availCards]);

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api.navUpdate(node.id, {
        name: name.trim() || node.name,
        description: description.trim() || null,
        sortOrder: Number.parseInt(sortOrder, 10) || 0,
        slug: slug.trim() || null,
      });
      if (isCatalog) {
        const prevCfg = (node.config as Record<string, unknown> | undefined) ?? {};
        await api.navUpdate(node.id, { config: { ...prevCfg, paged } });
        const items = (catalogItems ?? []).filter((b) => b.navId);
        await api.catalogSaveTree(node.id, items);
        const def = defaultPage && items.some((b) => b.navId === defaultPage) ? defaultPage : null;
        await api.catalogSetDefault(node.id, def);
      }
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" {...backdrop}>
      <div className="card card-pad modal-card nav-props" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>Свойства «{node.name}»</h3>
        {error ? <Alert kind="error">{error}</Alert> : null}

        <div className="form">
          <Field label="Название" htmlFor="navp-name">
            <input
              id="navp-name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={128}
            />
          </Field>
          <Field label="Описание" htmlFor="navp-desc">
            <input
              id="navp-desc"
              className="input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={2000}
            />
          </Field>
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <Field
              label="Порядок в меню"
              htmlFor="navp-sort"
              hint="Чем меньше число — тем выше пункт (у посадочных −1000…−950)"
            >
              <input
                id="navp-sort"
                className="input"
                type="number"
                width={110}
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
              />
            </Field>
            <Field label="Кастомное URL (slug)" htmlFor="navp-slug">
              <input
                id="navp-slug"
                className="input"
                placeholder="например blog/statya"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                maxLength={64}
              />
            </Field>
          </div>
        </div>

        {isCatalog ? (
          <div className="nav-props-catalog">
            <label className="switch-row" style={{ marginTop: 14 }}>
              <span className="switch-text">
                <span>Страничный режим</span>
                <span className="field-hint">каталог как блог: карточки статей с обложками, поиск и пагинация</span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                checked={paged}
                onChange={(e) => setPaged(e.target.checked)}
              />
            </label>
            <h4 style={{ margin: "14px 0 6px" }}>Страницы каталога</h4>
            {catalogItems === null ? (
              <div className="muted">Загрузка…</div>
            ) : catalogItems.length === 0 ? (
              <div className="muted">Страниц пока нет — добавьте страницы блога ниже.</div>
            ) : (
              <ol className="nav-props-pages">
                {catalogItems.map((b, i) => (
                  <li key={`${b.navId ?? b.title}-${i}`}>
                    <span className="nav-props-page-title">{b.title}</span>
                    {b.navId ? <span className="faint">#{b.navId}</span> : null}
                    <span className="nav-props-page-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm btn-icon"
                        title="Выше"
                        aria-label="Выше"
                        onClick={() => moveItem(i, -1)}
                        disabled={i === 0}
                      >
                        <IconUp size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm btn-icon"
                        title="Ниже"
                        aria-label="Ниже"
                        onClick={() => moveItem(i, 1)}
                        disabled={i === catalogItems.length - 1}
                      >
                        <IconChevron size={14} className="nav-props-chevron-down" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm btn-icon"
                        title="Убрать из каталога"
                        aria-label="Убрать из каталога"
                        onClick={() => removeItem(i)}
                      >
                        <IconX size={14} />
                      </button>
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
              <select
                className="input"
                style={{ height: 32, padding: "0 8px", fontSize: 13, width: 220 }}
                value={toAdd}
                onChange={(e) => setToAdd(e.target.value)}
                aria-label="Добавить страницу"
              >
                <option value="">— Добавить страницу… —</option>
                {candidates.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
              <Button size="sm" variant="ghost" onClick={addItem} disabled={!toAdd}>
                Добавить
              </Button>
            </div>
            <Field label="Страница по умолчанию (открывается при входе в каталог)" htmlFor="navp-default">
              <select
                id="navp-default"
                className="input"
                style={{ height: 32, padding: "0 8px", fontSize: 13, maxWidth: 320 }}
                value={defaultPage ? String(defaultPage) : ""}
                onChange={(e) => setDefaultPage(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">Первая в списке</option>
                {(catalogItems ?? [])
                  .filter((b) => b.navId)
                  .map((b) => (
                    <option key={b.navId} value={String(b.navId)}>
                      {b.title}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
        ) : null}

        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            Отмена
          </Button>
          <Button variant="primary" size="sm" onClick={() => void save()} disabled={busy}>
            {busy ? "Сохранение…" : "Сохранить"}
          </Button>
        </div>
      </div>
    </div>
  );
}
