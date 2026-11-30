import { Link, useLocation } from "react-router-dom";

import { config } from "@/utils/config";

const links = [
  { to: "/", label: "Home" },
  { to: "/health", label: "Health" },
];

export function Header() {
  const { pathname } = useLocation();
  return (
    <header
      style={{
        display: "flex",
        gap: 16,
        alignItems: "center",
        padding: "12px 24px",
        borderBottom: "1px solid #e5e7eb",
      }}
    >
      <strong>{config.appTitle}</strong>
      <nav style={{ display: "flex", gap: 12 }}>
        {links.map((link) => (
          <Link
            key={link.to}
            to={link.to}
            style={{ fontWeight: pathname === link.to ? 700 : 400, color: "#1d4ed8" }}
          >
            {link.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
