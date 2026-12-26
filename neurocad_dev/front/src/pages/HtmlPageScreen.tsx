// neurocad_dev/front/src/pages/HtmlPageScreen.tsx
//
// Экран модуля «Блог» (/core/blog/<navId>).
//
// Редактора у модуля нет: страницу создаёт и правит ассистент из чата
// (инструменты html_page_get / html_page_set / html_page_append через
// /blog/tools/call). Экран только ПОКАЗЫВАЕТ страницу прямо в div
// (HtmlPageBody, без iframe) — HTML приходит из /blog/div/{navId}.

import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/auth";

import { api, type NavNode } from "@/lib/api";
import { Alert, Button, Card, CardBody, Empty, Loading } from "@/components/ui";
import { IconRefresh } from "@/components/icons";
import { errorText, isForbidden, useAsync } from "@/lib/hooks";
import { useStatusLine } from "@/lib/status";
import { defineModule, type ModuleEntryProps } from "@/lib/modules";
import { HtmlPageBody } from "@/components/HtmlPageBody";
import { setHtmlPageInstance } from "@/lib/htmlPageInstance";

function HtmlPageView({ navId }: ModuleEntryProps) {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [node, setNode] = useState<NavNode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [pageHtml, setPageHtml] = useState("");
  const { loading } = useAsync(async () => {
    try {
      const next = await api.navNode(navId);
      // карточка могла сменить модуль (напр. раньше была элементом «Блог»,
      // а стала экземпляром «Каталога страниц») — уводим на экран её модуля
      if (next.module && next.module !== "blog") {
        navigate(`/core/${next.module}/${navId}`, { replace: true });
        return true;
      }
      setNode(next);
      setError(null);
      setDenied(false);
    } catch (err) {
      if (isForbidden(err)) {
        // не-админу чужую страницу не показываем (и «Нет доступа» тоже) — в навигатор
        if (!isAdmin) {
          navigate("/", { replace: true });
          return true;
        }
        setDenied(true);
      } else setError(errorText(err));
    }
    return true;
  }, [navId, navigate]);

  // Карточка, открытая из Навигатора: если она связана с экземпляром
  // «Каталог страниц» — открываем каталог (со своим меню) на этой странице;
  // если не связана — страница без левого меню, «Настройки» → свойства карточки.
  useEffect(() => {
    let alive = true;
    api
      .catalogLookup(navId)
      .then((res) => {
        if (!alive) return;
        const catalogNavId = res.catalogNavId ?? null;
        if (catalogNavId) {
          navigate(`/core/catalog/${catalogNavId}/page/${navId}`, { replace: true });
          return;
        }
        setHtmlPageInstance({ navId, catalogNavId: null });
      })
      .catch(() => {
        if (alive) setHtmlPageInstance({ navId, catalogNavId: null });
      });
    return () => {
      alive = false;
      setHtmlPageInstance(null);
    };
  }, [navId, navigate]);

  // Открытая карточка HTML-страницы — контекст для инструментов чата:
  // пока экран смонтирован, ассистент знает nav_id и получает html_page_*.
  useEffect(() => {
    (globalThis as { __neurocadHtmlNavId__?: number | null }).__neurocadHtmlNavId__ = navId;
    return () => {
      (globalThis as { __neurocadHtmlNavId__?: number | null }).__neurocadHtmlNavId__ = null;
    };
  }, [navId]);

  // HTML страницы (div-рендер). Перечитываем по фокусу/событию — если
  // разметка не изменилась, ничего не перерисовываем (нет мигания).
  const loadHtml = useCallback(async (id: number) => {
    try {
      const data = await api.htmlPageDiv(id);
      const next = data.html ?? "";
      setPageHtml((prev) => (prev === next ? prev : next));
    } catch {
      /* оставляем показанное */
    }
  }, []);
  useEffect(() => {
    void loadHtml(navId);
  }, [navId, loadHtml]);

  // После ответа ассистента страница могла измениться — обновляем
  // при возврате фокуса в окно (LLM правит из чата справа).
  const refresh = useCallback(() => {
    void loadHtml(navId);
  }, [loadHtml, navId]);
  useEffect(() => {
    const onFocus = () => refresh();
    const onChanged = () => refresh();
    window.addEventListener("focus", onFocus);
    window.addEventListener("neurocad:htmlpage-changed", onChanged);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("neurocad:htmlpage-changed", onChanged);
    };
  }, [refresh]);

  useStatusLine(denied ? "Нет доступа к разделу" : node ? `HTML-страница · ${node.name}` : "HTML-страница");

  return (
    <div className="page htmlpage-screen">
      <div className="page-head page-head--slim">
        <h1 className="page-title">{node?.name ?? "HTML-страница"}</h1>
        <div className="page-head-actions">
          <Button variant="ghost" size="sm" className="btn-icon" onClick={refresh} title="Обновить" aria-label="Обновить">
            <IconRefresh size={15} />
          </Button>
        </div>
      </div>

      {denied ? (
        <Card>
          <CardBody>
            <Empty title="Нет доступа к этому разделу" description="Раздел закрыт для вас. Войдите под пользователем, которому он открыт." />
          </CardBody>
        </Card>
      ) : null}
      {error ? <Alert kind="error">{error}</Alert> : null}
      {loading && !node && !error && !denied ? (
        <Card>
          <CardBody>
            <Loading label="Загрузка страницы…" />
          </CardBody>
        </Card>
      ) : null}

      {!denied && (node || !error) ? (
        <Card className="htmlpage-card">
          <CardBody className="htmlpage-frame-wrap">
            <HtmlPageBody html={pageHtml} />
          </CardBody>
        </Card>
      ) : null}

      <p className="muted htmlpage-hint">
        Страница редактируется ассистентом в чате: напишите, например, «создай HTML-страницу с заголовком и таблицей».
      </p>
    </div>
  );
};

/** Регистрируем экран для маршрута /core/blog/:navId. */
export const HtmlPageScreenModule = defineModule({
  name: "blog",
  title: "HTML-страница",
  pages: {
    "/core/blog/:navId": (props) => <HtmlPageView {...props} />,
  },
});

export { HtmlPageView };
