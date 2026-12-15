// neurocad_dev/front/src/AppRoutes.tsx

import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";

import { useAuth } from "./lib/auth";
import { Card, Loading } from "./components/ui";
import { AdminOverviewPage, AdminUsersPage } from "./pages/AdminPages";
import { AdminSettingsPage } from "./pages/SettingsPage";
import { AdminRolesPage } from "./pages/AdminRolesPage";
import { ModulesPage } from "./pages/ModulesPage";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from "./pages/PasswordPages";
import { ProfilePage } from "./pages/ProfilePage";
import { NavCatalogPage } from "./pages/NavCatalogPage";
import { ModuleHostPage } from "./pages/ModuleHostPage";
import { LegalPage } from "./pages/LegalPage";
import { Layout } from "./components/Layout";

/** "/" is public: a guest without a session still sees the shared catalogue. */
function HomeRoute() {
  // Главная — каталог (навигатор) для гостя и для вошедшего: одна оболочка
  // (шапка + сайдбар + подвал), у гостя в сайдбаре есть «Войти».
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  return (
    <Layout data-guest={!user || undefined}>
      <NavCatalogPage />
    </Layout>
  );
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
        <Route path="core/:module/:navId" element={<ModuleHostPage />} />
        <Route path="modules" element={<ModulesPage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route
          path="overview"
          element={
            <RequireAuth admin>
              <AdminOverviewPage />
            </RequireAuth>
          }
        />
        <Route
          path="users"
          element={
            <RequireAuth admin>
              <AdminUsersPage />
            </RequireAuth>
          }
        />
        <Route
          path="roles"
          element={
            <RequireAuth admin>
              <AdminRolesPage />
            </RequireAuth>
          }
        />
        <Route
          path="settings"
          element={
            <RequireAuth admin>
              <AdminSettingsPage />
            </RequireAuth>
          }
        />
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
      {/* a card opened from the shared catalogue while signed out */}
      <Route path="/core/:module/:navId" element={<ModuleHostPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
