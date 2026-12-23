// neurocad_dev/front/src/components/AuthMethods.tsx

// Extra sign-in methods registered by project modules.
//
// The library knows nothing about them: a module registers a provider (see
// neurocad_dev/back/auth/providers.py), the method shows up in /auth/config and
// this component renders what the provider described — a form with its fields
// or a button that leaves for an external page.
import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "@/lib/api";
import type { AuthMethod } from "@/lib/api";
import { errorText } from "@/lib/hooks";
import { Alert, Button, Field } from "@/components/ui";

interface Props {
  methods: AuthMethod[];
  remember: boolean;
  onError: (message: string) => void;
  onSignedIn: () => void;
}

/** The subset of the MAX mini app bridge we rely on (initData in window.WebApp). */
interface MiniAppBridge {
  initData?: string;
  ready?: () => void;
  expand?: () => void;
}

declare global {
  interface Window {
    WebApp?: MiniAppBridge;
  }
}

export function AuthMethods({ methods, remember, onError, onSignedIn }: Props) {
  const [miniBusy, setMiniBusy] = useState<string | null>(null);
  const triedAuto = useRef(false);

  const miniSignIn = useCallback(
    async (method: AuthMethod) => {
      const initData = window.WebApp?.initData;
      if (!initData) {
        onError("Вход через приложение работает внутри него — откройте сайт в приложении и повторите");
        return;
      }
      setMiniBusy(method.name);
      try {
        await api.providerLogin(method.name, { initData }, remember);
        onSignedIn();
      } catch (err) {
        onError(errorText(err));
      } finally {
        setMiniBusy(null);
      }
    },
    [onError, onSignedIn, remember],
  );

  // Внутри мини-приложения мост уже доступен — входим сразу, без нажатия.
  useEffect(() => {
    const mini = methods.find((m) => m.kind === "miniapp");
    if (!mini || triedAuto.current || !window.WebApp?.initData) return;
    triedAuto.current = true;
    window.WebApp.ready?.();
    window.WebApp.expand?.();
    void miniSignIn(mini);
  }, [methods, miniSignIn]);

  if (methods.length === 0) return null;
  return (
    <div className="auth-methods" style={{ display: "grid", gap: 12, marginTop: 16 }}>
      <div className="divider-label" aria-hidden>
        <span>или</span>
      </div>
      {methods.map((method) => (
        <div key={method.name} className="auth-method">
          <div className="auth-method-head">
            <strong style={{ fontSize: 14 }}>{method.title}</strong>
            {method.description ? (
              <span className="muted" style={{ fontSize: 12.5 }}>
                {" — "}
                {method.description}
              </span>
            ) : null}
          </div>
          {method.kind === "oauth" ? (
            <Button
              block
              onClick={() => {
                const next = window.location.pathname;
                const url = method.start_url ?? "";
                window.location.assign(
                  url.includes("{next}")
                    ? url.replace("{next}", encodeURIComponent(next))
                    : url || `/auth/providers/${encodeURIComponent(method.name)}/start`,
                );
              }}
            >
              Войти через {method.title}
            </Button>
          ) : method.kind === "miniapp" ? (
            <Button block loading={miniBusy === method.name} onClick={() => void miniSignIn(method)}>
              Войти через {method.title}
            </Button>
          ) : (
            <MethodForm method={method} remember={remember} onError={onError} onSignedIn={onSignedIn} />
          )}
        </div>
      ))}
    </div>
  );
}

interface FormProps {
  method: AuthMethod;
  remember: boolean;
  onError: (message: string) => void;
  onSignedIn: () => void;
}

function MethodForm({ method, remember, onError, onSignedIn }: FormProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const fields = method.fields.length
    ? method.fields
    : [
        { name: "login", label: "Логин", type: "text" },
        { name: "password", label: "Пароль", type: "password" },
      ];
  const complete = fields.every((field) => (values[field.name] ?? "").trim().length > 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await api.providerLogin(method.name, values, remember);
      onSignedIn();
    } catch (err) {
      const text = errorText(err);
      setMessage(text);
      onError(text);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit} autoComplete="on">
      {message ? <Alert kind="error">{message}</Alert> : null}
      {fields.map((field) => (
        <Field key={field.name} label={field.label || field.name} htmlFor={`${method.name}-${field.name}`}>
          <input
            id={`${method.name}-${field.name}`}
            className="input"
            type={field.type || "text"}
            autoComplete={field.type === "password" ? "current-password" : "username"}
            value={values[field.name] ?? ""}
            onChange={(e) => setValues((prev) => ({ ...prev, [field.name]: e.target.value }))}
            required
          />
        </Field>
      ))}
      <Button type="submit" variant="default" block loading={busy} disabled={!complete}>
        Войти через {method.title}
      </Button>
    </form>
  );
}
