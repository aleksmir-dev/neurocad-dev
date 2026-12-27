// neurocad_dev/front/src/pages/LoginPage.tsx

import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "@/lib/auth";
import { Alert, Button, Field, PasswordField } from "@/components/ui";
import { AuthMethods } from "@/components/AuthMethods";
import { Captcha, ExternalCaptcha } from "@/components/Captcha";
import { errorText } from "@/lib/hooks";

export function LoginPage() {
  const { login, config } = useAuth();
  const navigate = useNavigate();
  const location = useLocation() as { state?: { from?: string; message?: string } };
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice] = useState<string | null>(location.state?.message ?? null);
  const [captcha, setCaptcha] = useState<{ id: string; answer: string } | null>(null);
  const [externalToken, setExternalToken] = useState<string | null>(null);
  // Провайдер входа (модуль) возвращает ошибку редиректом: ?login_error=…
  const socialError = new URLSearchParams(window.location.search).get("login_error");

  const captchaKind = config?.captcha ?? "none";
  const needsCaptcha = captchaKind !== "none";
  const captchaSatisfied = useMemo(() => {
    if (!needsCaptcha) return true;
    if (captchaKind === "math") return captcha?.id && Boolean(captcha?.answer.trim());
    return Boolean(externalToken);
  }, [needsCaptcha, captchaKind, captcha, externalToken]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!captchaSatisfied) {
      setError("Пройдите проверку");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(identifier.trim(), password, remember, {
        captchaId: captchaKind === "math" ? captcha?.id : undefined,
        captchaAnswer: captchaKind === "math" ? captcha?.answer : undefined,
        captchaToken: captchaKind === "math" ? undefined : externalToken ?? undefined,
      });
      navigate(location.state?.from ?? "/", { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <div className="brand" style={{ justifyContent: "center", fontSize: 16 }}>
            <span className="brand-mark" aria-hidden>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M4 12h5l2.5-6 4 12L18 12h2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            {config?.appTitle ?? "neurocad-dev"}
          </div>
          <h1 className="page-title" style={{ marginTop: 14, fontSize: 20 }}>
            Вход
          </h1>
          <p className="muted" style={{ margin: 0 }}>
            Войдите, чтобы продолжить
          </p>
        </div>

        {notice ? (
          <div style={{ marginBottom: 14 }}>
            <Alert kind="success">{notice}</Alert>
          </div>
        ) : null}
        {error || socialError ? (
          <div style={{ marginBottom: 14 }}>
            <Alert kind="error">{error ?? socialError}</Alert>
          </div>
        ) : null}

        <form className="form" onSubmit={submit}>
          <Field label="Email или имя пользователя" htmlFor="identifier">
            <input
              id="identifier"
              className="input"
              value={identifier}
              autoComplete="username"
              autoFocus
              placeholder="you@example.com"
              onChange={(e) => setIdentifier(e.target.value)}
              required
            />
          </Field>
          <Field label="Пароль" htmlFor="password">
            <PasswordField
              id="password"
              value={password}
              onChange={setPassword}
              autoComplete="current-password"
              placeholder="••••••••"
            />
          </Field>

          <div className="between" style={{ marginTop: -4 }}>
            <label className="row muted" style={{ gap: 7, fontSize: 13, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                style={{ accentColor: "var(--accent)" }}
              />
              Запомнить меня
            </label>
            {config?.passwordResetEnabled ? (
              <Link to="/forgot-password" style={{ fontSize: 13 }}>
                Забыли пароль?
              </Link>
            ) : null}
          </div>

          {captchaKind === "math" ? (
            <Captcha value={captcha} onChange={setCaptcha} />
          ) : captchaKind === "yandex" || captchaKind === "cloudflare" ? (
            <ExternalCaptcha kind={captchaKind} siteKey={config?.captchaSiteKey ?? null} onToken={setExternalToken} />
          ) : null}

          <Button
            type="submit"
            variant="primary"
            block
            loading={busy}
            disabled={!identifier || !password || !captchaSatisfied}
          >
            Войти
          </Button>
        </form>

        <AuthMethods
          methods={config?.providers ?? []}
          remember={remember}
          onError={(message) => setError(message)}
          onSignedIn={() => navigate(location.state?.from ?? "/", { replace: true })}
        />


        {config?.registrationEnabled ? (
          <p className="muted" style={{ textAlign: "center", marginTop: 18, marginBottom: 0, fontSize: 13 }}>
            Нет аккаунта? <Link to="/register">Зарегистрироваться</Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}
