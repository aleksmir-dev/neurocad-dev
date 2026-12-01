// /admin/roles — roles and their rights per module.
//
// A role may read/write a module only if a row exists for it; no row means no
// access. `admin` is the superadmin role (it bypasses the table), `guest` is the
// role of a visitor without a session.
import { useCallback, useEffect, useMemo, useState } from "react";

import { api } from "@/lib/api";
import type { ModuleInfo, RoleInfo } from "@/lib/api";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Empty,
  Field,
  Loading,
  useToast,
} from "@/components/ui";
import { IconPlus, IconRefresh, IconShield, IconTrash } from "@/components/icons";
import { errorText } from "@/lib/hooks";

const ROLE_HINT: Record<string, string> = {
  admin: "Суперадмин: видит и может всё, права из таблицы ему не нужны.",
  user: "Обычные зарегистрированные пользователи.",
  guest: "Посетители без входа. Права этой роли решают, что они видят в общем пространстве.",
};

export function AdminRolesPage() {
  const toast = useToast();
  const [roles, setRoles] = useState<RoleInfo[] | null>(null);
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [nextRoles, nextModules] = await Promise.all([api.coreRoles(), api.coreModules()]);
      setRoles(nextRoles);
      setModules(nextModules);
      setActiveId((current) => current ?? nextRoles[0]?.id ?? null);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const active = useMemo(() => roles?.find((r) => r.id === activeId) ?? null, [roles, activeId]);

  async function toggleModule(module: string, canRead: boolean) {
    if (!active) return;
    setBusy(true);
    setError(null);
    try {
      const next = canRead
        ? await api.coreSetRight(active.id, { module, canRead: false, canWrite: false })
        : await api.coreSetRight(active.id, { module, canRead: true, canWrite: false });
      setRoles(next);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleWrite(module: string, canWrite: boolean) {
    if (!active) return;
    setBusy(true);
    try {
      setRoles(await api.coreSetRight(active.id, { module, canRead: true, canWrite }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeRole(role: RoleInfo) {
    if (!window.confirm(`Удалить роль «${role.title}»?`)) return;
    setBusy(true);
    try {
      const next = await api.coreDeleteRole(role.id);
      setRoles(next);
      setActiveId(next[0]?.id ?? null);
      toast("Роль удалена", "success");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function renameRole(role: RoleInfo, title: string) {
    if (!title.trim() || title === role.title) return;
    try {
      setRoles(await api.coreUpdateRole(role.id, { title: title.trim() }));
    } catch (err) {
      setError(errorText(err));
    }
  }

  if (!roles) {
    return (
      <div className="page">
        {error ? <Alert kind="error">{error}</Alert> : <Loading label="Загрузка ролей…" />}
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Роли и доступ</h1>
          <p className="muted page-sub">
            Права выдаются на модуль. Нет права — модуль не виден и карточка не открывается.
          </p>
        </div>
        <div className="page-head-actions">
          <Button variant="primary" onClick={() => setCreating((v) => !v)}>
            <IconPlus size={15} /> Роль
          </Button>
          <Button variant="ghost" size="sm" className="btn-icon" onClick={() => void load()} title="Обновить">
            <IconRefresh size={15} />
          </Button>
        </div>
      </header>

      {error ? (
        <div style={{ marginBottom: 14 }}>
          <Alert kind="error">{error}</Alert>
        </div>
      ) : null}

      {creating ? (
        <CreateRole
          onCancel={() => setCreating(false)}
          onCreated={async (role) => {
            setCreating(false);
            await load();
            setActiveId(role.id);
          }}
        />
      ) : null}

      <div className="roles-layout">
        <Card className="roles-list">
          <CardHeader title="Роли" />
          <div className="roles-list-body">
            {roles.map((role) => (
              <button
                key={role.id}
                type="button"
                className={`role-item${role.id === activeId ? " active" : ""}`}
                onClick={() => setActiveId(role.id)}
              >
                <span className="role-item-title">
                  {role.title}
                  {role.isSystem ? <Badge kind="default">системная</Badge> : null}
                </span>
                <span className="faint role-item-code">
                  {role.code} · {role.rights.length} модул.
                </span>
              </button>
            ))}
          </div>
        </Card>

        {active ? (
          <Card className="roles-rights">
            <CardHeader
              title={
                <span className="card-title-row">
                  <IconShield size={15} /> {active.title}
                  <span className="faint role-code">{active.code}</span>
                </span>
              }
              aside={
                active.isSystem ? null : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="btn-icon"
                    title="Удалить роль"
                    disabled={busy}
                    onClick={() => void removeRole(active)}
                  >
                    <IconTrash size={14} />
                  </Button>
                )
              }
            />
            <CardBody className="stack-sm">
              {ROLE_HINT[active.code] ? <p className="settings-hint">{ROLE_HINT[active.code]}</p> : null}

              {!active.isSystem ? (
                <Field label="Название" htmlFor={`role-title-${active.id}`}>
                  <input
                    id={`role-title-${active.id}`}
                    className="input"
                    defaultValue={active.title}
                    onBlur={(e) => void renameRole(active, e.target.value)}
                  />
                </Field>
              ) : null}

              {active.code === "admin" ? (
                <Alert kind="info">Суперадмину права не нужны — он видит все модули.</Alert>
              ) : modules.length === 0 ? (
                <Empty title="Нет модулей" description="Положите папку в /core/ и перезапустите приложение." />
              ) : (
                <div className="rights-table">
                  {modules.map((module) => {
                    const right = active.rights.find((r) => r.module === module.name);
                    return (
                      <div className="rights-row" key={module.name}>
                        <label className="rights-name">
                          <input
                            type="checkbox"
                            className="switch"
                            role="switch"
                            checked={Boolean(right?.canRead)}
                            disabled={busy}
                            onChange={() => void toggleModule(module.name, Boolean(right?.canRead))}
                          />
                          <span className="rights-text">
                            <span>{module.title}</span>
                            <span className="faint">
                              {module.name}
                              {module.isPresent ? "" : " · модуль не найден в /core/"}
                            </span>
                          </span>
                        </label>
                        <label className={`rights-write${right ? "" : " disabled"}`}>
                          <input
                            type="checkbox"
                            checked={Boolean(right?.canWrite)}
                            disabled={busy || !right}
                            onChange={() => void toggleWrite(module.name, !right?.canWrite)}
                          />
                          запись
                        </label>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardBody>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function CreateRole({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (role: RoleInfo) => Promise<void>;
}) {
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const role = await api.coreCreateRole({ code: code.trim(), title: title.trim() });
      await onCreated(role);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="nav-create">
      <CardBody>
        <form className="form" onSubmit={submit}>
          {error ? <Alert kind="error">{error}</Alert> : null}
          <Field label="Название" htmlFor="new-role-title">
            <input
              id="new-role-title"
              className="input"
              value={title}
              autoFocus
              placeholder="Например, «Аудитор»"
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </Field>
          <Field label="Код" htmlFor="new-role-code" hint="латиница в нижнем регистре: auditor">
            <input
              id="new-role-code"
              className="input mono"
              value={code}
              pattern="[a-z][a-z0-9_-]{1,31}"
              onChange={(e) => setCode(e.target.value.toLowerCase())}
              required
            />
          </Field>
          <div className="row">
            <Button type="submit" variant="primary" loading={busy} disabled={!code || !title}>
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
