// neurocad_dev/front/src/components/Footer.tsx
//
// Нижние виджеты оболочки:
//   • StatusBar — строка контекста страницы (живёт в среднем блоке контента);
//   • AppFooter — подвал по законодательству РФ: © бренд слева, правовые
//     ссылки справа (на узком экране — иконки-«шарики»).
// Всё всегда видно: shell занимает ровно высоту окна, скроллится только .main.

import { Link } from "react-router-dom";

import { useAuth } from "@/lib/auth";
import { legalLinks } from "@/lib/legal";

/** Строка статуса над подвалом: контекст страницы. */
export function StatusBar({ text }: { text?: string }) {
  return (
    <div className="app-statusbar" role="status" aria-live="polite" aria-label="Статус">
      <span className="statusbar-context" title={text || undefined}>
        {text || ""}
      </span>
    </div>
  );
}

/** Иконки-«шарики» для юридических ссылок на узком экране. */
function LegalIcon({ kind }: { kind: string }) {
  const common = {
    width: 16, height: 16, viewBox: "0 0 24 24", fill: "none",
    stroke: "currentColor", strokeWidth: 1.7,
    strokeLinecap: "round" as const, strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (kind.includes("privacy")) {
    return (
      <svg {...common}><path d="M12 3l7 3v6c0 4.2-2.9 7.6-7 9-4.1-1.4-7-4.8-7-9V6l7-3z" /><path d="M9 12l2 2 4-4" /></svg>
    );
  }
  if (kind.includes("terms")) {
    return (
      <svg {...common}><path d="M7 3h8l4 4v14H7z" /><path d="M15 3v4h4" /><path d="M10 12h6M10 16h6" /></svg>
    );
  }
  if (kind.includes("rules")) {
    return (
      <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></svg>
    );
  }
  if (kind.includes("contacts")) {
    return (
      <svg {...common}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>
    );
  }
  return (
    <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></svg>
  );
}

/** Подвал: копирайт и правовые ссылки (на узком экране — иконки «шарики»). */
export function AppFooter() {
  const { config } = useAuth();
  const year = new Date().getFullYear();
  const title = config?.appTitle ?? "neurocad-dev";
  const links = legalLinks();

  return (
    <footer className="app-footer" role="contentinfo">
      <span className="footer-copy">
        © {year} {title}
      </span>
      <div className="footer-right">
        <nav className="footer-links" aria-label="Документы">
          {links.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="footer-link"
              title={item.label}
              aria-label={item.label}
            >
              <span className="footer-link-text">{item.label}</span>
              <span className="footer-link-icon">
                <LegalIcon kind={item.to} />
              </span>
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
