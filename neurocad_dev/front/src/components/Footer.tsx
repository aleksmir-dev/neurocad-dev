// neurocad_dev/front/src/components/Footer.tsx
//
// Подвал страницы: то, что нужно по законодательству РФ — бренд и копирайт,
// ссылки на правовые документы и контакты. Ссылки ведут на СВОИ страницы
// продукта (/legal/:doc) — их текст задаёт проект в своём конфиге (см.
// `lib/legal.ts`): библиотека только показывает каркас, тексты — владельца.

import { Link } from "react-router-dom";

import { useAuth } from "@/lib/auth";
import { legalLinks } from "@/lib/legal";

export function AppFooter() {
  const { config } = useAuth();
  const year = new Date().getFullYear();
  const title = config?.appTitle ?? "neurocad-dev";
  const links = legalLinks();

  return (
    <footer className="app-footer" role="contentinfo">
      <div className="footer-inner">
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
        <span className="footer-contact">
          Контакты: <a href="mailto:info@neurocad-dev.ru">info@neurocad-dev.ru</a>
        </span>
      </div>
    </footer>
  );
}
