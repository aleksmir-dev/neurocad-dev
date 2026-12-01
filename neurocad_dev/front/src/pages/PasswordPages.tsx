// neurocad_dev/front/src/pages/PasswordPages.tsx

import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Alert, Button } from "@/components/ui";
import { errorText } from "@/lib/hooks";

export function VerifyEmailPage() {
  const { token } = useParams();
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState<"busy" | "ok" | "error">("busy");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setState("error");
      setError("Ссылка неполная: нет токена подтверждения.");
      return;
    }
    let alive = true;
    api
      .verifyEmail(token)
      .then(async () => {
        if (!alive) return;
        await refresh();
        setState("ok");
        setTimeout(() => navigate("/login", { replace: true }), 1800);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setError(errorText(err));
        setState("error");
      });
    return () => {
      alive = false;
    };
  }, [token, refresh, navigate]);

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <h1 className="page-title" style={{ fontSize: 20 }}>
          Подтверждение email
        </h1>
        {state === "busy" ? (
          <div className="row muted">
            <span className="spinner" /> Проверяем ссылку…
          </div>
        ) : state === "ok" ? (
          <Alert kind="success">Email подтверждён. Перенаправляем на страницу входа…</Alert>
        ) : (
          <>
            <Alert kind="error">{error}</Alert>
            <p style={{ marginTop: 16, marginBottom: 0 }}>
              <Link to="/login">Ко входу</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const { config } = useAuth();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.requestReset(email.trim());
      setSent(res.message);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <h1 className="page-title" style={{ fontSize: 20 }}>
          Восстановление пароля
        </h1>
        <p className="page-subtitle" style={{ marginBottom: 18 }}>
          Укажите email, и мы пришлём ссылку для сброса пароля.
        </p>

        {config && !config.passwordResetEnabled ? (
          <Alert kind="warn">
            Восстановление отключено администратором. Обратитесь к администратору сервиса.
          </Alert>
        ) : sent ? (
          <Alert kind="success">{sent}</Alert>
        ) : (
          <form className="form" onSubmit={submit}>
            {error ? <Alert kind="error">{error}</Alert> : null}
            <div className="field">
              <label className="label" htmlFor="email">
                Email
              </label>
              <input
                id="email"
                className="input"
                type="email"
                value={email}
                autoComplete="email"
                placeholder="you@example.com"
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <Button type="submit" variant="primary" block loading={busy} disabled={!email}>
              Отправить письмо
            </Button>
          </form>
        )}

        <p className="muted" style={{ textAlign: "center", marginTop: 18, marginBottom: 0, fontSize: 13 }}>
          <Link to="/login">Вернуться ко входу</Link>
        </p>
      </div>
    </div>
  );
}

export function ResetPasswordPage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    if (password !== confirm) {
      setError("Пароли не совпадают");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.resetPassword(token, password);
      navigate("/login", { replace: true, state: { message: "Пароль обновлён. Войдите с новым паролем." } });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <h1 className="page-title" style={{ fontSize: 20 }}>
          Новый пароль
        </h1>
        <p className="page-subtitle" style={{ marginBottom: 18 }}>
          Придумайте новый пароль для вашего аккаунта.
        </p>
        {!token ? (
          <Alert kind="error">Ссылка неполная: нет токена сброса.</Alert>
        ) : (
          <form className="form" onSubmit={submit}>
            {error ? <Alert kind="error">{error}</Alert> : null}
            <div className="field">
              <label className="label" htmlFor="password">
                Новый пароль
              </label>
              <input
                id="password"
                className="input"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="confirm">
                Повторите пароль
              </label>
              <input
                id="confirm"
                className="input"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
            </div>
            <Button type="submit" variant="primary" block loading={busy} disabled={password.length < 8}>
              Сохранить пароль
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
