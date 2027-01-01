// neurocad_dev/front/src/AppRoutes.tsx

import { createElement, useEffect, useState } from "react";
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import type { ReactNode } from "react";

import { api } from "./lib/api";

import { useAuth } from "./lib/auth";
import { readLastCard } from "./lib/lastCard";
import { Card, Loading } from "./components/ui";
import { AdminOverviewPage, AdminUsersPage } from "./pages/AdminPages";
import { AdminSettingsPage, UserSettingsPage } from "./pages/SettingsPage";
import { SectionSettingsPage } from "./pages/SettingsSectionsPage";
import { ChatInfoPage } from "./pages/ChatInfoPage";
import { DomainsPage } from "./pages/DomainsPage";
import { AdminRolesPage } from "./pages/AdminRolesPage";
import { ModulesPage } from "./pages/ModulesPage";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from "./pages/PasswordPages";
import { ProfilePage } from "./pages/ProfilePage";
import { NavCatalogPage } from "./pages/NavCatalogPage";
import { ModuleHostPage } from "./pages/ModuleHostPage";
import { ModuleSettingsPage } from "./pages/ModuleSettingsPage";
import { LegalPage } from "./pages/LegalPage";
import { Layout } from "./components/Layout";
import { matchModulePage, renderEntry, registry } from "./lib/modules";

/** «Настройки»: суперадмину — настройки приложения, пользователю — тема. */
function SettingsRoute() {
  const { isAdmin, loading } = useAuth();
  if (loading) return <Card><Loading label="Загрузка…" /></Card>;
  return isAdmin ? <AdminSettingsPage /> : <UserSettingsPage />;
}

/** "/" is public: a guest without a session still sees the shared catalogue,
 *  unless the project turned the guest navigator off — then the guest is sent
 *  to the first landing page (HTML-страница со slug, серверный рендер). */
function HomeRoute() {
  // Главная — каталог (навигатор) для вошедшего; у гостя в сайдбаре — «Войти».
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // Пункт меню «Навигатор» ведёт на /?nav=1 — это явный запрос дерева
  // навигатора: не редиректим на домашнюю страницу проекта (напр. /assistent).
  const skipLanding = new URLSearchParams(location.search).get("nav") === "1";
  const [redirecting, setRedirecting] = useState(false);
  // Пока /api/menu не ответил, решение «куда вести с главной» неизвестно.
  // Держим Splash, чтобы навигатор не промелькивал перед редиректом на
  // посадочную (после ответа либо уходим на target, либо рисуем навигатор).
  const [homeChecked, setHomeChecked] = useState(false);
  useEffect(() => {
    if (loading) return;
    if (skipLanding) {
      setRedirecting(false);
      setHomeChecked(true);
      return;
    }
    let alive = true;
    api
      .menu()
      .then((res) => {
        if (!alive) return;
        // вошедшему с главной: если задана дом. страница (app.home_path /
        // личная home_path профиля) — туда; иначе — последняя открытая карточка
        // модуля (запомнена в браузере); совсем новый пользователь остаётся
        // в навигаторе. Конкретные модули библиотека не знает: стартовая
        // страница задаётся настройкой, а не именем модуля в коде.
        let userHome = res.home ?? "";
        if (!userHome) {
          const last = readLastCard();
          if (last) userHome = last.path;
        }
        // гостю — главная посадочная (guestHome), иначе первая из списка
        const target = user
          ? userHome
          : (res.guestHome || (res.guest ?? [])[0]?.path || "");
        if (target && window.location.pathname !== target) {
          setRedirecting(true);
          navigate(target, { replace: true });
          return;
        }
        setHomeChecked(true);
      })
      .catch(() => {
        /* нет меню — покажем навигатор как раньше */
        if (alive) setHomeChecked(true);
      });
    return () => {
      alive = false;
    };
  }, [loading, user, navigate, skipLanding]);
  if (loading || redirecting || !homeChecked) return <Splash />;
  return (
    <Layout data-guest={!user || undefined}>
      <Overridable pattern="/">
        <NavCatalogPage />
      </Overridable>
    </Layout>
  );
}

/** Экран модуля (карточка): открыт и гостю — доступ решает сервер
 *  («Нет доступа к этому разделу» если карточка не открыта гостю). */
function CoreRoute() {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  return (
    <Layout data-guest={!user || undefined}>
      <ModuleHostPage />
    </Layout>
  );
}

/** Ловит экраны модулей с собственным путём (например, /generator), зарегистрированные
 *  через defineModule; всё остальное — на главную. */
function ModuleOrHome() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Splash />;
  if (matchModulePage(location.pathname)) {
    return (
      <Layout data-guest={!user || undefined}>
        <ModuleHostPage />
      </Layout>
    );
  }
  return <Navigate to="/" replace />;
}

function Splash() {
  return (
    <div className="auth-wrap">
      <Card>
        <Loading label="Загрузка…" />
      </Card>
    </div>
  );
}

/**
 * Экран ядра, который модуль может ЗАМЕНИТЬ (``defineModule({replaces: [...]})``).
 * Если модуль объявил замену для пути-шаблона (например
 * ``"/core/webapp/:navId/users"``) — рисуется его экран; иначе — штатный.
 * Обёртки (RequireAuth/GuestOnly/Layout) остаются на месте.
 */
function Overridable({ pattern, children }: { pattern: string; children: ReactNode }) {
  const params = useParams();
  const override = registry().pageOverride(pattern);
  if (!override) return <>{children}</>;
  return (
    <>
      {createElement(override.page, {
        navId: Number(params.navId ?? 0),
        params: params as Record<string, string | undefined>,
      })}
    </>
  );
}

function RequireAuth({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const { user, loading, isAdmin } = useAuth();
  const location = useLocation();
  if (loading) return <Splash />;
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  if (admin && !isAdmin) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <GuestOnly>
            <Overridable pattern="/login">
              <LoginPage />
            </Overridable>
          </GuestOnly>
        }
      />
      <Route
        path="/register"
        element={
          <GuestOnly>
            <Overridable pattern="/register">
              <RegisterPage />
            </Overridable>
          </GuestOnly>
        }
      />
      <Route
        path="/forgot-password"
        element={
          <GuestOnly>
            <Overridable pattern="/forgot-password">
              <ForgotPasswordPage />
            </Overridable>
          </GuestOnly>
        }
      />
      <Route path="/reset-password/:token" element={<Overridable pattern="/reset-password/:token"><ResetPasswordPage /></Overridable>} />
      <Route path="/verify-email/:token" element={<Overridable pattern="/verify-email/:token"><VerifyEmailPage /></Overridable>} />

      <Route
        element={
          <RequireAuth>
            <Layout>
              <Outlet />
            </Layout>
          </RequireAuth>
        }
      >
        <Route path="modules" element={<Overridable pattern="/modules"><ModulesPage /></Overridable>} />
        {/* Экземпляр webapp: системные разделы живут внутри него: /core/webapp/<navId>/users|roles|settings|profile (/core/webapp/0/... — корневой) */}
        <Route
          path="core/webapp/:navId/users"
          element={
            <RequireAuth admin>
              <Overridable pattern="/core/webapp/:navId/users">
                <AdminUsersPage />
              </Overridable>
            </RequireAuth>
          }
        />
        <Route
          path="core/webapp/:navId/roles"
          element={
            <RequireAuth admin>
              <Overridable pattern="/core/webapp/:navId/roles">
                <AdminRolesPage />
              </Overridable>
            </RequireAuth>
          }
        />
        <Route path="core/webapp/:navId/settings" element={<Overridable pattern="/core/webapp/:navId/settings"><SettingsRoute /></Overridable>} />
        {/* Разделы приложения (меню суперадмина): у каждого — свои настройки */}
        <Route
          path="core/webapp/:navId/auth"
          element={
            <RequireAuth admin>
              <Overridable pattern="/core/webapp/:navId/auth">
                <SectionSettingsPage section="auth" />
              </Overridable>
            </RequireAuth>
          }
        />
        <Route
          path="core/webapp/:navId/mail"
          element={
            <RequireAuth admin>
              <Overridable pattern="/core/webapp/:navId/mail">
                <SectionSettingsPage
                  section="mail"
                  hint="SMTP — отправка писем платформы (подтверждение e-mail, восстановление пароля, уведомления) и адрес сайта для ссылок в письмах."
                />
              </Overridable>
            </RequireAuth>
          }
        />
        <Route
          path="core/webapp/:navId/llm"
          element={
            <RequireAuth admin>
              <Overridable pattern="/core/webapp/:navId/llm">
                <SectionSettingsPage
                  section="llm"
                  hint="LLM-провайдер для чата-поддержки и модулей, которые обращаются к модели (ассистент, писатель, агенты)."
                />
              </Overridable>
            </RequireAuth>
          }
        />
        <Route
          path="core/webapp/:navId/legal"
          element={
            <RequireAuth admin>
              <Overridable pattern="/core/webapp/:navId/legal">
                <SectionSettingsPage
                  section="legal"
                  hint="Тексты документов подвала: политика конфиденциальности, пользовательское соглашение, правила, контакты (/legal/:doc)."
                />
              </Overridable>
            </RequireAuth>
          }
        />
        <Route
          path="core/webapp/:navId/domains"
          element={
            <RequireAuth admin>
              <Overridable pattern="/core/webapp/:navId/domains">
                <DomainsPage />
              </Overridable>
            </RequireAuth>
          }
        />
        <Route
          path="core/webapp/:navId/chat"
          element={
            <RequireAuth admin>
              <Overridable pattern="/core/webapp/:navId/chat">
                <ChatInfoPage />
              </Overridable>
            </RequireAuth>
          }
        />
        {/* Настройки модуля: у каждого модуля свой блок (SETTINGS в module.py) */}
        <Route
          path="module/:module/settings"
          element={
            <RequireAuth admin>
              <ModuleSettingsPage />
            </RequireAuth>
          }
        />
        <Route path="core/webapp/:navId/profile" element={<Overridable pattern="/core/webapp/:navId/profile"><ProfilePage /></Overridable>} />
        <Route path="core/webapp/:navId/overview" element={<RequireAuth admin><Overridable pattern="/core/webapp/:navId/overview"><AdminOverviewPage /></Overridable></RequireAuth>} />
        {/* старые адреса: редирект на корневой webapp */}
        <Route path="profile" element={<Navigate to="/core/webapp/0/profile" replace />} />
        <Route path="overview" element={<Navigate to="/core/webapp/0/overview" replace />} />
        <Route path="users" element={<Navigate to="/core/webapp/0/users" replace />} />
        <Route path="roles" element={<Navigate to="/core/webapp/0/roles" replace />} />
        <Route path="settings" element={<Navigate to="/core/webapp/0/settings" replace />} />
      </Route>

      <Route
        path="/legal/:doc"
        element={
          <Layout data-guest>
            <Overridable pattern="/legal/:doc">
              <LegalPage />
            </Overridable>
          </Layout>
        }
      />
      <Route path="/" element={<HomeRoute />} />
      {/* экраны модулей-карточек: открыты и гостю; доступ проверяет сервер */}
      <Route path="/core/:module/:navId" element={<CoreRoute />} />
      <Route path="/core/:module/:navId/*" element={<CoreRoute />} />
      <Route path="*" element={<ModuleOrHome />} />
    </Routes>
  );
}
