// neurocad_dev/front/src/components/Footer.tsx
//
// Нижняя полоса оболочки (statusbar, как в VS Code): слева — строка контекста
// текущей страницы (её пишет страница через useStatusLine), справа — подвал
// по законодательству РФ: копирайт/бренд, правовые ссылки и контакты.
//
// Полоса всегда видна в окне: shell занимает ровно высоту окна, скроллится
// только содержимое (.main), а не страница.

import { Link } from "react-router-dom";

import { useAuth } from "@/lib/auth";
import { legalLinks } from "@/lib/legal";

export function AppFooter({ status }: { status?: string }) {
  const { config } = useAuth();
  const year = new Date().getFullYear();
  const title = config?.appTitle ?? "neurocad-dev";
  const links = legalLinks();

  return (
    <footer className="app-statusbar" role="contentinfo" aria-label="Статус и документы">
      <span className="statusbar-context" title={status || undefined}>
        {status || ""}
      </span>
      <span className="statusbar-sep" aria-hidden />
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
