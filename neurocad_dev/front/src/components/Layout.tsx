// neurocad_dev/front/src/components/Layout.tsx

import type { PropsWithChildren } from "react";
import { NavLink, useNavigate } from "react-router-dom";

import { useAuth } from "@/lib/auth";
import { Avatar, Badge } from "./ui";
import { IconGrid, IconKey, IconLogout, IconSettings, IconShield, IconSliders, IconUsers } from "./icons";

function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 12h5l2.5-6 4 12L18 12h2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function Layout({ children }: PropsWithChildren) {
  const { user, config, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

  async function doLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <NavLink to="/" className="brand">
          <BrandMark />
          <span className="hide-sm">{config?.appTitle ?? "neurocad-dev"}</span>
        </NavLink>

        <nav className="nav" aria-label="Основная навигация">
          <NavLink to="/" end className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
            <IconGrid size={15} />
            <span className="nav-label">Каталог</span>
          </NavLink>
          <NavLink to="/profile" className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
            <IconSettings size={15} />
            <span className="nav-label">Профиль</span>
          </NavLink>
          {isAdmin ? (
            <>
              <NavLink to="/admin" end className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
                <IconShield size={15} />
                <span className="nav-label">Обзор</span>
              </NavLink>
              <NavLink to="/admin/users" className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
                <IconUsers size={15} />
                <span className="nav-label">Пользователи</span>
              </NavLink>
              <NavLink to="/admin/roles" className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
                <IconKey size={15} />
                <span className="nav-label">Роли</span>
              </NavLink>
              <NavLink to="/admin/settings" className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
                <IconSliders size={15} />
                <span className="nav-label">Настройки</span>
              </NavLink>
            </>
          ) : null}
        </nav>

        {user ? (
          <div className="topbar-user">
            <Avatar name={user.profile.displayName || user.username} />
            <div className="username" style={{ lineHeight: 1.25 }}>
              <div style={{ fontSize: 13, fontWeight: 500 }}>{user.profile.displayName || user.username}</div>
              <div className="faint" style={{ fontSize: 11.5 }}>
                {user.role === "admin" ? "администратор" : "пользователь"}
              </div>
            </div>
            {user.isVerified ? null : (
              <span className="hide-sm">
                <Badge kind="warn">не подтверждён</Badge>
              </span>
            )}
            <button className="btn btn-ghost btn-sm" onClick={doLogout} title="Выйти">
              <IconLogout size={16} />
            </button>
          </div>
        ) : null}
      </header>

      <main className="main">{children}</main>
    </div>
  );
}
