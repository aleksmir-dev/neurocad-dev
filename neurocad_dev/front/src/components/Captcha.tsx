// neurocad_dev/front/src/components/Captcha.tsx

import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import type { CaptchaChallenge } from "@/lib/api";
import { Alert, Button } from "./ui";
import { IconRefresh } from "./icons";

type Props = {
  value: { id: string; answer: string } | null;
  onChange: (v: { id: string; answer: string } | null) => void;
};

/**
 * Math captcha (the default). Renders nothing when the backend says the
 * captcha kind is not "math" — the pages then rely on the external widget.
 */
export function Captcha({ value, onChange }: Props) {
  const [challenge, setChallenge] = useState<CaptchaChallenge | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    api
      .captcha()
      .then((c) => {
        if (!alive) return;
        setChallenge(c);
        if (c.kind !== "math") onChange(null);
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  if (error) {
    return (
      <Alert kind="error">
        Капча недоступна: {error}
        <div style={{ marginTop: 8 }}>
          <Button size="sm" onClick={() => setTick((t) => t + 1)}>
            Повторить
          </Button>
        </div>
      </Alert>
    );
  }

  if (!challenge || challenge.kind !== "math") return null;

  return (
    <div className="field">
      <span className="label">Проверка, что вы не робот</span>
      <div className="captcha-box">
        <span className="captcha-question">{challenge.question}</span>
        <span className="faint">=</span>
        <input
          className="input"
          style={{ maxWidth: 110 }}
          inputMode="numeric"
          autoComplete="off"
          value={value?.id === challenge.id ? value.answer : ""}
          onChange={(e) => onChange({ id: challenge.id, answer: e.target.value })}
          aria-label="Ответ на пример"
          placeholder="ответ"
        />
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ marginLeft: "auto" }}
          onClick={() => setTick((t) => t + 1)}
          title="Другой пример"
          aria-label="Другой пример"
        >
          <IconRefresh size={15} />
        </button>
      </div>
    </div>
  );
}

/** Yandex SmartCaptcha / Cloudflare Turnstile widget (loaded lazily). */
export function ExternalCaptcha({
  kind,
  siteKey,
  onToken,
}: {
  kind: "yandex" | "cloudflare";
  siteKey: string | null;
  onToken: (token: string | null) => void;
}) {
  useEffect(() => {
    if (!siteKey) return;

    const globalKey = kind === "yandex" ? "smartCaptcha" : "turnstile";
    const containerId = `captcha-${kind}`;

    const mount = () => {
      const g = (window as unknown as Record<string, any>)[globalKey];
      if (!g) return;
      const el = document.getElementById(containerId);
      if (!el) return;
      if (kind === "yandex") {
        g.render(el, {
          sitekey: siteKey,
          callback: (token: string) => onToken(token),
          hl: "ru",
        });
      } else {
        g.render(el, { sitekey: siteKey, callback: (token: string) => onToken(token) });
      }
    };

    const scriptSrc =
      kind === "yandex"
        ? "https://smartcaptcha.yandexcloud.net/captcha.js"
        : "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

    let script = document.querySelector<HTMLScriptElement>(`script[data-captcha="${kind}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = scriptSrc;
      script.async = true;
      script.defer = true;
      script.dataset.captcha = kind;
      script.onload = mount;
      document.head.appendChild(script);
    } else {
      mount();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, siteKey]);

  if (!siteKey) {
    return <Alert kind="warn">Капча включена в настройках, но ключ сайта не задан.</Alert>;
  }
  return <div id={`captcha-${kind}`} />;
}
