// neurocad_dev/front/src/pages/RegisterPage.tsx

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { api } from "@/lib/api";
import type { CaptchaKind } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Alert, Button, Field, PasswordField } from "@/components/ui";
import { Captcha, ExternalCaptcha } from "@/components/Captcha";
import { errorText } from "@/lib/hooks";

export function passwordScore(pw: string): { score: 0 | 1 | 2 | 3; label: string } {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[A-Za-zА-Яа-я]/.test(pw) && /\d/.test(pw)) s++;
  if (/[^\w\s]/.test(pw)) s++;
  const score = Math.min(3, s) as 0 | 1 | 2 | 3;
  return { score, label: ["слабый", "слабый", "средний", "хороший"][score] };
}

export function PasswordStrength({ value }: { value: string }) {
  if (!value) return null;
  const { score, label } = passwordScore(value);
  const colors = ["var(--line-strong)", "#c98a3a", "#5e93e0", "var(--success)"];
  return (
    <div style={{ display: "grid", gap: 5 }}>
      <div style={{ display: "flex", gap: 4 }}>
        {[1, 2, 3].map((i) => (
          <span
            key={i}
            style={{
              height: 3,
              flex: 1,
              borderRadius: 2,
              background: score >= i ? colors[score] : "var(--line)",
              transition: "background 0.2s",
            }}
          />
        ))}
      </div>
      <span className="hint">Надёжность пароля: {label}</span>
    </div>
  );
}

export function RegisterPage() {
  const { config, setUser } = useAuth();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [captcha, setCaptcha] = useState<{ id: string; answer: string } | null>(null);
  const [externalToken, setExternalToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ message: string; emailSent: boolean } | null>(null);

  const captchaKind: CaptchaKind = config?.captcha ?? "none";
  const needsCaptcha = captchaKind !== "none";
  const captchaSatisfied = useMemo(() => {
    if (!needsCaptcha) return true;
    if (captchaKind === "math") return Boolean(captcha?.id && captcha.answer.trim());
    return Boolean(externalToken);
  }, [needsCaptcha, captchaKind, captcha, externalToken]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("Пароли не совпадают");
      return;
    }
    setBusy(true);
    try {
      const res = await api.register({
        email: email.trim(),
        username: username.trim(),
        password,
        displayName: displayName.trim() || undefined,
        captchaId: captchaKind === "math" ? captcha?.id : undefined,
        captchaAnswer: captchaKind === "math" ? captcha?.answer : undefined,
        captchaToken: captchaKind !== "math" && needsCaptcha ? (externalToken ?? undefined) : undefined,
      });
      setDone(res);
      // Auto-login only when the backend verified the account immediately.
      if (config && !config.emailVerificationRequired) {
        try {
          setUser(await api.me());
        } catch {
          /* ignore — user can log in manually */
        }
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    async function resend() {
      setResending(true);
      setResent(null);
      try {
        const r = await api.resendVerification(email.trim());
        setResent(r.message || "Письмо отправлено повторно.");
      } catch (err) {
        setError(errorText(err));
      } finally {
        setResending(false);
      }
    }

    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <h1 className="page-title" style={{ fontSize: 20 }}>
            Проверьте почту
          </h1>
          <p className="muted">{done.message}</p>
          <Alert kind={done.emailSent ? "info" : "warn"}>
            {done.emailSent
              ? "Письмо с подтверждением отправлено. Перейдите по ссылке из письма."
              : "SMTP не настроен — письмо не отправлено. Попросите администратора подтвердить аккаунт."}
          </Alert>
          {resent ? (
            <div style={{ marginTop: 12 }}>
              <Alert kind="success">{resent}</Alert>
            </div>
          ) : null}
          {error ? (
            <div style={{ marginTop: 12 }}>
              <Alert kind="error">{error}</Alert>
            </div>
          ) : null}
          <div style={{ marginTop: 16 }}>
            <Button variant="ghost" block loading={resending} onClick={resend}>
              Отправить письмо повторно
            </Button>
          </div>
          <p style={{ marginTop: 18, marginBottom: 0 }}>
            <Link to="/login">Вернуться ко входу</Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <h1 className="page-title" style={{ fontSize: 20 }}>
          Регистрация
        </h1>
        <p className="page-subtitle" style={{ marginBottom: 18 }}>
          Создайте аккаунт{config?.emailVerificationRequired ? " — понадобится подтверждение по email" : ""}
        </p>

        {error ? (
          <div style={{ marginBottom: 14 }}>
            <Alert kind="error">{error}</Alert>
          </div>
        ) : null}

        <form className="form" onSubmit={submit}>
          <Field label="Email" htmlFor="email">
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
          </Field>
          <Field label="Имя пользователя" htmlFor="username" hint="Латиница, цифры, _ и -">
            <input
              id="username"
              className="input"
              value={username}
              autoComplete="username"
              placeholder="alex"
              pattern="[A-Za-z0-9_-]{3,32}"
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </Field>
          <Field label="Отображаемое имя" htmlFor="displayName" hint="Необязательно">
            <input
              id="displayName"
              className="input"
              value={displayName}
              autoComplete="name"
              placeholder="Александр"
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </Field>
          <Field label="Пароль" htmlFor="password" hint="Минимум 8 символов">
            <PasswordField
              id="password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              placeholder="••••••••"
            />
            <PasswordStrength value={password} />
          </Field>
          <Field label="Повторите пароль" htmlFor="confirm">
            <PasswordField
              id="confirm"
              value={confirm}
              onChange={setConfirm}
              autoComplete="new-password"
              placeholder="••••••••"
              invalid={Boolean(confirm) && confirm !== password}
            />
          </Field>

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
            disabled={!email || !username || password.length < 8 || !captchaSatisfied}
          >
            Создать аккаунт
          </Button>
        </form>


        <p className="muted" style={{ textAlign: "center", marginTop: 18, marginBottom: 0, fontSize: 13 }}>
          Уже есть аккаунт? <Link to="/login">Войти</Link>
        </p>
      </div>
    </div>
  );
}
