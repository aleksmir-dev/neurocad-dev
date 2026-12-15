// neurocad_dev/front/src/components/Footer.tsx
//
// Два нижних виджета оболочки (как в VS Code):
//   • StatusBar — тонкая строка контекста текущей страницы (useStatusLine);
//   • AppFooter — подвал по законодательству РФ: © бренд, правовые ссылки
//     «шариками» (chips, переносятся на узком экране), контакты.
// Оба всегда видны: shell занимает ровно высоту окна, скроллится только .main.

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

/** Подвал: копирайт, правовые ссылки-«шарики», контакты. */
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
      <nav className="footer-links" aria-label="Документы">
        {links.map((item) => (
          <Link key={item.to} to={item.to} className="footer-link">
            {item.label}
          </Link>
        ))}
      </nav>
      <a className="footer-contact" href="mailto:info@neurocad-dev.ru">
        info@neurocad-dev.ru
      </a>
    </footer>
  );
}
