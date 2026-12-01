import { useState } from "react";

import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  PasswordField,
  useToast,
} from "@/components/ui";
import { errorText } from "@/lib/hooks";
import { PasswordStrength } from "./RegisterPage";

function formatDate(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  return d.toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short" });
}

export function ProfilePage() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [displayName, setDisplayName] = useState(user?.profile.displayName ?? "");
  const [phone, setPhone] = useState(user?.profile.phone ?? "");
  const [bio, setBio] = useState(user?.profile.bio ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [username, setUsername] = useState(user?.username ?? "");
  const [busyProfile, setBusyProfile] = useState(false);
  const [busyAccount, setBusyAccount] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busyPassword, setBusyPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user) return null;

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusyProfile(true);
    setError(null);
    try {
      setUser(
        await api.updateProfile({
          displayName: displayName.trim() || null,
          phone: phone.trim() || null,
          bio: bio.trim() || null,
        }),
      );
      toast("Профиль сохранён", "success");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyProfile(false);
    }
  }

  async function saveAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusyAccount(true);
    setError(null);
    try {
      setUser(await api.updateAccount({ email: email.trim(), username: username.trim() }));
      toast("Данные аккаунта обновлены", "success");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyAccount(false);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setBusyPassword(true);
    setError(null);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      toast("Пароль изменён", "success");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyPassword(false);
    }
  }

  return (
    <div className="stack">
      <div className="between">
        <div className="row" style={{ gap: 12 }}>
          <Avatar name={user.profile.displayName || user.username} size={46} />
          <div>
            <div className="page-title" style={{ fontSize: 20, margin: 0 }}>
              {user.profile.displayName || user.username}
            </div>
            <div className="muted">
              {user.email} ·{" "}
              {user.role === "admin" ? <Badge kind="accent">администратор</Badge> : <Badge>пользователь</Badge>}
            </div>
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {user.isVerified ? <Badge kind="ok">email подтверждён</Badge> : <Badge kind="warn">email не подтверждён</Badge>}
          <span className="faint hide-sm">с {formatDate(user.createdAt)}</span>
        </div>
      </div>

      {error ? <Alert kind="error" onClose={() => setError(null)}>{error}</Alert> : null}

      <div className="grid-2">
        <Card>
          <CardHeader title="Профиль" />
          <form className="card-body form" onSubmit={saveProfile}>
            <Field label="Отображаемое имя" htmlFor="displayName">
              <input
                id="displayName"
                className="input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Как к вам обращаться"
              />
            </Field>
            <Field label="Телефон" htmlFor="phone">
              <input
                id="phone"
                className="input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+7 999 123-45-67"
                inputMode="tel"
              />
            </Field>
            <Field label="О себе" htmlFor="bio" hint="До 500 символов">
              <textarea
                id="bio"
                className="textarea"
                rows={4}
                maxLength={500}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Пара слов о вас"
                style={{ resize: "vertical" }}
              />
            </Field>
            <div>
              <Button type="submit" variant="primary" loading={busyProfile}>
                Сохранить
              </Button>
            </div>
          </form>
        </Card>

        <div className="stack">
          <Card>
            <CardHeader title="Аккаунт" />
            <form className="card-body form" onSubmit={saveAccount}>
              <Field label="Email" htmlFor="email">
                <input id="email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label="Имя пользователя" htmlFor="username">
                <input
                  id="username"
                  className="input"
                  value={username}
                  pattern="[A-Za-z0-9_-]{3,32}"
                  onChange={(e) => setUsername(e.target.value)}
                />
              </Field>
              <div>
                <Button type="submit" loading={busyAccount}>
                  Обновить
                </Button>
              </div>
            </form>
          </Card>

          <Card>
            <CardHeader title="Пароль" />
            <form className="card-body form" onSubmit={changePassword}>
              <Field label="Текущий пароль" htmlFor="currentPassword">
                <PasswordField
                  id="currentPassword"
                  value={currentPassword}
                  onChange={setCurrentPassword}
                  autoComplete="current-password"
                />
              </Field>
              <Field label="Новый пароль" htmlFor="newPassword" hint="Минимум 8 символов">
                <PasswordField id="newPassword" value={newPassword} onChange={setNewPassword} autoComplete="new-password" />
                <PasswordStrength value={newPassword} />
              </Field>
              <div>
                <Button
                  type="submit"
                  loading={busyPassword}
                  disabled={!currentPassword || newPassword.length < 8}
                >
                  Изменить пароль
                </Button>
              </div>
            </form>
          </Card>
        </div>
      </div>
    </div>
  );
}

export { formatDate };
