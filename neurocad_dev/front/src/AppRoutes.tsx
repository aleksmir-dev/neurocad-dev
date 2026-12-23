// neurocad_dev/front/src/AppRoutes.tsx

import { useEffect, useState } from "react";
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import type { ReactNode } from "react";

import { api } from "./lib/api";

import { useAuth } from "./lib/auth";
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
import { matchModulePage } from "./lib/modules";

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
  useEffect(() => {
    if (loading) return;
    if (skipLanding) {
      setRedirecting(false);
      return;
    }
    let alive = true;
    api
      .menu()
      .then((res) => {
        if (!alive) return;
        // вошедшему с главной — домашняя страница проекта (напр. /assistent);
        // гостю — главная посадочная (guestHome), иначе первая из списка
        const target = user
          ? (res.home ?? "")
          : (res.guestHome || (res.guest ?? [])[0]?.path || "");
        if (target && window.location.pathname !== target) {
          setRedirecting(true);
          navigate(target, { replace: true });
        }
      })
      .catch(() => {
        /* нет меню — покажем навигатор как раньше */
      });
    return () => {
      alive = false;
    };
  }, [loading, user, navigate, skipLanding]);
  if (loading || redirecting) return <Splash />;
  return (
    <Layout data-guest={!user || undefined}>
      <NavCatalogPage />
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
            <LoginPage />
          </GuestOnly>
        }
      />
      <Route
        path="/register"
        element={
          <GuestOnly>
            <RegisterPage />
          </GuestOnly>
        }
      />
      <Route
        path="/forgot-password"
        element={
          <GuestOnly>
            <ForgotPasswordPage />
          </GuestOnly>
        }
      />
      <Route path="/reset-password/:token" element={<ResetPasswordPage />} />
      <Route path="/verify-email/:token" element={<VerifyEmailPage />} />

      <Route
        element={
          <RequireAuth>
            <Layout>
              <Outlet />
            </Layout>
          </RequireAuth>
        }
      >
        <Route path="modules" element={<ModulesPage />} />
        {/* Экземпляр webapp: системные разделы живут внутри него: /core/webapp/<navId>/users|roles|settings|profile (/core/webapp/0/... — корневой) */}
        <Route
          path="core/webapp/:navId/users"
          element={
            <RequireAuth admin>
              <AdminUsersPage />
            </RequireAuth>
          }
        />
        <Route
          path="core/webapp/:navId/roles"
          element={
            <RequireAuth admin>
              <AdminRolesPage />
            </RequireAuth>
          }
        />
        <Route path="core/webapp/:navId/settings" element={<SettingsRoute />} />
        {/* Разделы приложения (меню суперадмина): у каждого — свои настройки */}
        <Route
          path="core/webapp/:navId/auth"
          element={
            <RequireAuth admin>
              <SectionSettingsPage section="auth" />
            </RequireAuth>
          }
        />
        <Route
          path="core/webapp/:navId/mail"
          element={
            <RequireAuth admin>
              <SectionSettingsPage
                section="mail"
                hint="SMTP — отправка писем платформы (подтверждение e-mail, восстановление пароля, уведомления) и адрес сайта для ссылок в письмах."
              />
            </RequireAuth>
          }
        />
        <Route
          path="core/webapp/:navId/llm"
          element={
            <RequireAuth admin>
              <SectionSettingsPage
                section="llm"
                hint="LLM-провайдер для чата-поддержки и модулей, которые обращаются к модели (ассистент, писатель, агенты)."
              />
            </RequireAuth>
          }
        />
        <Route
          path="core/webapp/:navId/legal"
          element={
            <RequireAuth admin>
              <SectionSettingsPage
                section="legal"
                hint="Тексты документов подвала: политика конфиденциальности, пользовательское соглашение, правила, контакты (/legal/:doc)."
              />
            </RequireAuth>
          }
        />
        <Route
          path="core/webapp/:navId/domains"
          element={
            <RequireAuth admin>
              <DomainsPage />
            </RequireAuth>
          }
        />
        <Route
          path="core/webapp/:navId/chat"
          element={
            <RequireAuth admin>
              <ChatInfoPage />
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
        <Route path="core/webapp/:navId/profile" element={<ProfilePage />} />
        <Route path="core/webapp/:navId/overview" element={<RequireAuth admin><AdminOverviewPage /></RequireAuth>} />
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
            <LegalPage />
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
