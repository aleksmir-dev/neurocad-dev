// neurocad_dev/front/src/components/HtmlPageBody.tsx
//
// Показ HTML-страницы (модуль htmlpage) прямо в <div> — без iframe.
//
// Раньше страница грузилась в iframe (/htmlpage/render/<id>): при каждом
// обновлении (фокус окна, правка ассистентом) iframe пересоздавался — статья
// пропадала и появлялась через секунду. Здесь HTML вставляется в div:
//   • <style> и <link> из страницы работают (документ тот же);
//   • <script> перезапускаются вручную (innerHTML их не исполняет);
//   • клики по ссылкам «/...» идут через SPA-роутер (без перезагрузки окна),
//     якоря «#...» остаются обычными ссылками внутри страницы.

import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";

type Props = {
  html: string;
  className?: string;
};

export function HtmlPageBody({ html, className }: Props) {
  const ref = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();

  // HTML + перезапуск <script> (innerHTML не исполняет скрипты)
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.innerHTML = html;
    el.querySelectorAll("script").forEach((old) => {
      const s = document.createElement("script");
      for (const attr of Array.from(old.attributes)) s.setAttribute(attr.name, attr.value);
      s.textContent = old.textContent ?? "";
      old.replaceWith(s);
    });
  }, [html]);

  // клики по внутренним ссылкам («/assistent», «/wallet», ...) — через SPA-роутер
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const a = target?.closest ? (target.closest("a[href]") as HTMLAnchorElement | null) : null;
      if (!a) return;
      if (a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href") || "";
      if (!(href.charAt(0) === "/" && href.charAt(1) !== "/")) return;
      e.preventDefault();
      navigate(href);
    };
    el.addEventListener("click", onClick);
    return () => el.removeEventListener("click", onClick);
  }, [navigate]);

  return <div ref={ref} className={className ? `htmlpage-body ${className}` : "htmlpage-body"} />;
}
