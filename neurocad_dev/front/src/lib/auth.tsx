// neurocad_dev/front/src/lib/auth.tsx

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import { api, ApiError, setUnauthorizedHandler } from "./api";
import { initChat, resetChat } from "../chat/aai/services/chat/store.js";
import type { PublicConfig, User } from "./api";

interface AuthState {
  user: User | null;
  config: PublicConfig | null;
  loading: boolean;
  isAdmin: boolean;
  login: (
    identifier: string,
    password: string,
    remember: boolean,
    captcha?: { captchaId?: string; captchaAnswer?: string; captchaToken?: string },
  ) => Promise<User>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  reloadConfig: () => Promise<void>;
  setUser: (user: User | null) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const userRef = useRef<User | null>(null);

  // Единая точка смены пользователя (вход/выход/регистрация/профиль).
  // При смене id сбрасываем стор чата и поднимаем историю заново; заодно
  // выставляем гостевой флаг, который читает db.ts. Раньше после входа с уже
  // открытым гостевым доком флаг оставался true, и initChat грузил пустую
  // гостевую историю из localStorage вместо сервера — диалоги не открывались.
  const setUser = useCallback((next: User | null) => {
    const prevId = userRef.current?.id ?? null;
    const nextId = next?.id ?? null;
    userRef.current = next;
    (globalThis as { __neurocadChatGuest__?: boolean }).__neurocadChatGuest__ = !next;
    setUserState(next);
    if (prevId !== nextId) {
      resetChat();
      void initChat();
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      setUser(await api.me());
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401) throw err;
      setUser(null);
    }
  }, [setUser]);

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null));
    return () => setUnauthorizedHandler(null);
  }, [setUser]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [cfg] = await Promise.all([api.config(), refresh()]);
        if (alive) setConfig(cfg);
      } catch {
        /* backend not reachable — pages will show their own errors */
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [refresh]);

  // Заголовок вкладки — название сайта из APP_TITLE (как в шапке),
  // а не статичный «neurocad-dev» из index.html.
  useEffect(() => {
    if (config?.appTitle) document.title = config.appTitle;
  }, [config?.appTitle]);

  const login = useCallback(
    async (
      identifier: string,
      password: string,
      remember: boolean,
      captcha?: { captchaId?: string; captchaAnswer?: string; captchaToken?: string },
    ) => {
      const me = await api.login(identifier, password, remember, captcha);
      // история чата — у каждого пользователя своя: setUser сбросит стор
      // и поднимет серверную историю уже без гостевого флага
      setUser(me);
      // Модули в /auth/config зависят от роли: перечитываем после входа, иначе
      // выпадающий список модулей в «Добавить» остаётся гостевым (пустым).
      try {
        setConfig(await api.config());
      } catch {
        /* not critical */
      }
      return me;
    },
    [setUser],
  );

  const reloadConfig = useCallback(async () => {
    setConfig(await api.config());
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      // setUser переключит чат в гостевой режим и заново поднимет историю
      setUser(null);
      try {
        setConfig(await api.config());
      } catch {
        /* not critical */
      }
    }
  }, [setUser]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      config,
      loading,
      isAdmin: user?.role === "admin",
      login,
      logout,
      refresh,
      reloadConfig,
      setUser,
    }),
    [user, config, loading, login, logout, refresh, reloadConfig, setUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
