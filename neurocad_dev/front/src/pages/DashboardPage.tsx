// neurocad_dev/front/src/pages/DashboardPage.tsx

import { Link } from "react-router-dom";

import { useAuth } from "@/lib/auth";
import { Avatar, Badge, Card, CardBody, CardHeader } from "@/components/ui";
import { IconShield, IconUsers } from "@/components/icons";
import { formatDate } from "./ProfilePage";

export function DashboardPage() {
  const { user, isAdmin, config } = useAuth();
  if (!user) return null;

  return (
    <div className="stack">
      <div className="between">
        <div>
          <h1 className="page-title" style={{ margin: 0 }}>
            Здравствуйте, {user.profile.displayName || user.username}
          </h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            {config?.appTitle ?? "neurocad-dev"}
            {config?.env ? ` · ${config.env}` : ""}
          </p>
        </div>
        <Badge kind={user.isVerified ? "ok" : "warn"}>
          {user.isVerified ? "аккаунт подтверждён" : "подтвердите email"}
        </Badge>
      </div>

      <div className="grid-2">
        <Card>
          <CardHeader title="Ваш аккаунт" />
          <CardBody>
            <div className="row" style={{ gap: 12 }}>
              <Avatar name={user.profile.displayName || user.username} size={42} />
              <div>
                <div style={{ fontWeight: 500 }}>{user.email}</div>
                <div className="muted" style={{ fontSize: 13 }}>
                  @{user.username} · {user.role === "admin" ? "администратор" : "пользователь"}
                </div>
              </div>
            </div>
            <div className="divider" />
            <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 16px", margin: 0 }}>
              <dt className="muted">Регистрация</dt>
              <dd style={{ margin: 0 }}>{formatDate(user.createdAt)}</dd>
              <dt className="muted">Последний вход</dt>
              <dd style={{ margin: 0 }}>{user.lastLoginAt ? formatDate(user.lastLoginAt) : "—"}</dd>
            </dl>
            <div style={{ marginTop: 16 }}>
              <Link to="/profile" className="btn btn-sm">
                Редактировать профиль
              </Link>
            </div>
          </CardBody>
        </Card>

        {isAdmin ? (
          <Card>
            <CardHeader title="Администрирование" />
            <CardBody className="stack">
              <p className="muted" style={{ margin: 0 }}>
                Управление пользователями, ролями и доступом.
              </p>
              <div className="row" style={{ flexWrap: "wrap" }}>
                <Link to="/admin/users" className="btn">
                  <IconUsers size={15} /> Пользователи
                </Link>
                <Link to="/admin" className="btn">
                  <IconShield size={15} /> Обзор
                </Link>
              </div>
            </CardBody>
          </Card>
        ) : (
          <Card>
            <CardHeader title="Начало работы" />
            <CardBody className="stack">
              <p className="muted" style={{ margin: 0 }}>
                Библиотека neurocad-dev даёт из коробки авторизацию, профили и админку. Добавляйте свои
                модули в <span className="mono">app/core/</span> — они подключатся автоматически.
              </p>
            </CardBody>
          </Card>
        )}
      </div>
    </div>
  );
}
