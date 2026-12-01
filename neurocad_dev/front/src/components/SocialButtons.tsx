// neurocad_dev/front/src/components/SocialButtons.tsx

//
// Only providers the server reports as enabled AND configured are rendered —
// the UI never advertises a method that would fail.
import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "@/lib/api";
import type { SocialProvider } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { providerMark } from "./providers";

/** The subset of the MAX mini app bridge we rely on. */
interface MaxWebApp {
  initData?: string;
  ready?: () => void;
  expand?: () => void;
}

declare global {
  interface Window {
    WebApp?: MaxWebApp;
  }
}

export function SocialButtons({ next = "/", compact = false }: { next?: string; compact?: boolean }) {
  const { config, setUser } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const triedMax = useRef(false);
  const providers = config?.social ?? [];

  const signInWithMax = useCallback(
    async (provider: SocialProvider) => {
      const initData = window.WebApp?.initData;
      if (!initData) {
        setError("Вход через MAX работает внутри приложения MAX — откройте сайт там и повторите");
        return;
      }
      setBusy(provider.provider);
      setError(null);
      try {
        await api.maxToken(initData, true);
        setUser(await api.me());
      } catch (err) {
        setError(err instanceof Error ? err.message : "Не удалось войти через MAX");
      } finally {
        setBusy(null);
      }
    },
    [setUser],
  );

  // Inside the MAX mini app the bridge is already available: sign in silently.
  useEffect(() => {
    const max = providers.find((p) => p.kind === "miniapp");
    if (!max || triedMax.current || !window.WebApp?.initData) return;
    triedMax.current = true;
    window.WebApp.ready?.();
    window.WebApp.expand?.();
    void signInWithMax(max);
  }, [providers, signInWithMax]);

  if (providers.length === 0) return null;

  function start(provider: SocialProvider) {
    if (provider.kind === "miniapp") {
      void signInWithMax(provider);
      return;
    }
    window.location.href = api.socialStartUrl(provider.provider, next);
  }

  return (
    <div className={`social-login${compact ? " social-login--compact" : ""}`}>
      <div className="divider" role="separator">
        <span>или через</span>
      </div>
      <div className="social-buttons">
        {providers.map((provider) => (
          <button
            key={provider.provider}
            type="button"
            className="btn social-btn"
            onClick={() => start(provider)}
            disabled={busy !== null}
            title={`Войти через ${provider.title}`}
          >
            <span className={`social-mark social-mark--${provider.provider}`}>
              {providerMark(provider.provider)}
            </span>
            <span className="social-title">{provider.title}</span>
            {busy === provider.provider ? <span className="spinner-sm" aria-hidden /> : null}
          </button>
        ))}
      </div>
      {error ? <p className="social-error">{error}</p> : null}
    </div>
  );
}
