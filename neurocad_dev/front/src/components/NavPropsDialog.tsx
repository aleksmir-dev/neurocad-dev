// neurocad_dev/front/src/components/NavPropsDialog.tsx
//
// «Свойства» карточки навигатора: только собственные свойства карточки —
// название, описание, порядок в меню, кастомный URL (slug).
// Настройки модулей (каталог страниц, блог и т.п.) — в настройках модуля
// (шестерёнка «Настройки» внизу сайдбара), а не здесь.

import { useState } from "react";

import { api, type NavNode } from "@/lib/api";
import { Alert, Button, Field, useBackdropClose } from "@/components/ui";
import { errorText } from "@/lib/hooks";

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
  const backdrop = useBackdropClose(onClose);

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
