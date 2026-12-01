// neurocad_dev/front/src/pages/AdminPages.tsx

import { useCallback, useEffect, useMemo, useState } from "react";

import { api } from "@/lib/api";
import type { AdminStats, Role, User } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Empty,
  Field,
  PasswordField,
  useToast,
} from "@/components/ui";
import { IconLink, IconPlus, IconRefresh, IconSearch, IconTrash, IconUsers } from "@/components/icons";
import { SkeletonCards, SkeletonRows } from "@/components/Skeleton";
import { errorText } from "@/lib/hooks";
import { formatDate } from "./ProfilePage";

const PAGE = 20;

export function AdminUsersPage() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [items, setItems] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await api.adminUsers({
        search: search.trim() || undefined,
        role: role || undefined,
        status: status || undefined,
        limit: PAGE,
        offset,
      });
      setItems(page.items);
      setTotal(page.total);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [search, role, status, offset]);

  useEffect(() => {
    const t = setTimeout(load, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  async function patch(id: number, body: { role?: Role; isActive?: boolean; isVerified?: boolean }) {
    try {
      const updated = await api.adminUpdateUser(id, body);
      setItems((prev) => prev.map((u) => (u.id === id ? updated : u)));
      toast("Сохранено", "success");
    } catch (err) {
      toast(errorText(err), "error");
    }
  }

  async function remove(u: User) {
    if (!window.confirm(`Удалить пользователя ${u.username} (${u.email})? Действие необратимо.`)) return;
    try {
      await api.adminDeleteUser(u.id);
      setItems((prev) => prev.filter((x) => x.id !== u.id));
      setTotal((t) => Math.max(0, t - 1));
      toast("Пользователь удалён", "success");
    } catch (err) {
      toast(errorText(err), "error");
    }
  }

  async function resetPassword(u: User) {
    try {
      const { temporaryPassword } = await api.adminResetPassword(u.id);
      await navigator.clipboard?.writeText(temporaryPassword).catch(() => undefined);
      window.alert(
        `Временный пароль для ${u.username}:\n\n${temporaryPassword}\n\nСкопирован в буфер обмена. Попросите пользователя сменить его после входа.`,
      );
    } catch (err) {
      toast(errorText(err), "error");
    }
  }

  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.floor(offset / PAGE) + 1;

  return (
    <div className="stack">
      <div className="between">
        <div>
          <h1 className="page-title" style={{ margin: 0 }}>
            Пользователи
          </h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            Всего: {total}
          </p>
        </div>
        <div className="row">
          <Button onClick={load} title="Обновить">
            <IconRefresh size={15} /> <span className="hide-sm">Обновить</span>
          </Button>
          <Button variant="primary" onClick={() => setShowCreate((v) => !v)}>
            <IconPlus size={15} /> Создать
          </Button>
        </div>
      </div>

      {error ? <Alert kind="error">{error}</Alert> : null}

      {showCreate ? (
        <CreateUserCard
          onCreated={(u) => {
            setShowCreate(false);
            setItems((prev) => [u, ...prev]);
            setTotal((t) => t + 1);
            toast(`Пользователь ${u.username} создан`, "success");
          }}
          onCancel={() => setShowCreate(false)}
        />
      ) : null}

      <div className="toolbar">
        <div className="search">
          <span className="search-icon">
            <IconSearch size={15} />
          </span>
          <input
            className="input"
            placeholder="Поиск по email, имени, display name…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setOffset(0);
            }}
          />
        </div>
        <select
          className="select"
          style={{ width: "auto" }}
          value={role}
          onChange={(e) => {
            setRole(e.target.value as Role | "");
            setOffset(0);
          }}
          aria-label="Роль"
        >
          <option value="">Все роли</option>
          <option value="admin">Администраторы</option>
          <option value="user">Пользователи</option>
        </select>
        <select
          className="select"
          style={{ width: "auto" }}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setOffset(0);
          }}
          aria-label="Статус"
        >
          <option value="">Любой статус</option>
          <option value="active">Активные</option>
          <option value="blocked">Заблокированные</option>
          <option value="unverified">Без подтверждения</option>
        </select>
      </div>

      {loading && items.length === 0 ? (
        <Card>
          <CardBody>
            <SkeletonRows rows={6} columns={5} />
          </CardBody>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <Empty title="Пользователи не найдены" description="Измените поиск или фильтры." />
        </Card>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Пользователь</th>
                  <th>Роль</th>
                  <th>Статус</th>
                  <th className="hide-sm">Регистрация</th>
                  <th className="hide-sm">Вход</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((u) => {
                  const isMe = u.id === me?.id;
                  return (
                    <tr key={u.id} className="user-row">
                      <td data-label="Пользователь">
                        <div className="row">
                          <Avatar name={u.profile.displayName || u.username} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 500 }}>
                              {u.profile.displayName || u.username}
                              {isMe ? <span className="faint"> (вы)</span> : null}
                            </div>
                            <div className="muted" style={{ fontSize: 12.5 }}>
                              {u.email}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td data-label="Роль">
                        <select
                          className="select role-select"
                          value={u.role}
                          disabled={isMe}
                          onChange={(e) => patch(u.id, { role: e.target.value as Role })}
                          aria-label="Роль"
                        >
                          <option value="user">пользователь</option>
                          <option value="admin">админ</option>
                        </select>
                      </td>
                      <td data-label="Статус">
                        <div className="row status-cell">
                          {u.isActive ? <Badge kind="ok">активен</Badge> : <Badge kind="danger">заблокирован</Badge>}
                          {u.isVerified ? null : <Badge kind="warn">не подтверждён</Badge>}
                        </div>
                      </td>
                      <td className="muted hide-sm nowrap" data-date="Регистрация:">{formatDate(u.createdAt)}</td>
                      <td className="muted hide-sm nowrap" data-date="Вход:">{u.lastLoginAt ? formatDate(u.lastLoginAt) : "—"}</td>
                      <td data-label="Действия" className="actions-cell">
                        <div className="actions">
                          <Button
                            size="sm"
                            disabled={isMe}
                            onClick={() => patch(u.id, { isActive: !u.isActive })}
                            title={u.isActive ? "Заблокировать" : "Разблокировать"}
                            aria-label={u.isActive ? `Заблокировать ${u.username}` : `Разблокировать ${u.username}`}
                          >
                            {u.isActive ? "Блок" : "Разблок."}
                          </Button>
                          {u.isVerified ? null : (
                            <Button size="sm" onClick={() => patch(u.id, { isVerified: true })}>
                              Подтв.
                            </Button>
                          )}
                          <Button
                            size="sm"
                            onClick={() => resetPassword(u)}
                            title="Сбросить пароль"
                            aria-label={`Сбросить пароль ${u.username}`}
                          >
                            Пароль
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            className="btn-icon"
                            disabled={isMe}
                            onClick={() => remove(u)}
                            title="Удалить"
                            aria-label={`Удалить ${u.username}`}
                          >
                            <IconTrash size={14} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="between">
            <span className="muted" style={{ fontSize: 13 }}>
              Страница {page} из {pages}
            </span>
            <div className="row">
              <Button size="sm" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - PAGE))}>
                Назад
              </Button>
              <Button
                size="sm"
                disabled={offset + PAGE >= total}
                onClick={() => setOffset((o) => o + PAGE)}
              >
                Вперёд
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function CreateUserCard({ onCreated, onCancel }: { onCreated: (u: User) => void; onCancel: () => void }) {
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("user");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onCreated(await api.adminCreateUser({ email: email.trim(), username: username.trim(), password, role }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Новый пользователь"
        aside={
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Отмена
          </Button>
        }
      />
      <form className="card-body form" onSubmit={submit}>
        {error ? <Alert kind="error">{error}</Alert> : null}
        <div className="grid-2">
          <Field label="Email" htmlFor="new-email">
            <input id="new-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label="Имя пользователя" htmlFor="new-username">
            <input
              id="new-username"
              className="input"
              value={username}
              pattern="[A-Za-z0-9_-]{3,32}"
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </Field>
        </div>
        <div className="grid-2">
          <Field label="Пароль" htmlFor="new-password" hint="Минимум 8 символов">
            <PasswordField id="new-password" value={password} onChange={setPassword} autoComplete="new-password" />
          </Field>
          <Field label="Роль" htmlFor="new-role">
            <select id="new-role" className="select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="user">пользователь</option>
              <option value="admin">админ</option>
            </select>
          </Field>
        </div>
        <div>
          <Button type="submit" variant="primary" loading={busy} disabled={!email || !username || password.length < 8}>
            Создать пользователя
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function AdminOverviewPage() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .adminStats()
      .then(setStats)
      .catch((err) => setError(errorText(err)));
  }, []);

  const cards = useMemo(
    () =>
      stats
        ? [
            { label: "Пользователей", value: stats.users, icon: <IconUsers size={15} /> },
            { label: "Активных", value: stats.active, icon: <Badge kind="ok">●</Badge> },
            { label: "Подтверждённых", value: stats.verified, icon: <Badge kind="accent">●</Badge> },
            { label: "Администраторов", value: stats.admins, icon: <Badge>●</Badge> },
            { label: "Новых за 7 дней", value: stats.new7d, icon: <Badge kind="warn">●</Badge> },
            { label: "Соцвходов", value: stats.social, icon: <IconLink size={15} /> },
          ]
        : [],
    [stats],
  );

  return (
    <div className="stack">
      <h1 className="page-title" style={{ margin: 0 }}>
        Обзор
      </h1>
      {error ? <Alert kind="error">{error}</Alert> : null}
      {!stats && !error ? <SkeletonCards count={6} /> : null}
      {stats ? (
        <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
          {cards.map((c) => (
            <Card key={c.label}>
              <CardBody>
                <div className="row muted" style={{ gap: 7, fontSize: 13 }}>
                  {c.icon}
                  {c.label}
                </div>
                <div style={{ fontSize: 26, fontWeight: 600, marginTop: 6, letterSpacing: "-0.02em" }}>{c.value}</div>
              </CardBody>
            </Card>
          ))}
        </div>
      ) : null}
    </div>
  );
}
