// neurocad_dev/front/src/pages/HtmlPageScreen.tsx
//
// Экран модуля «HTML-страница» (/core/htmlpage/<navId>).
//
// Редактора у модуля нет: страницу создаёт и правит ассистент из чата
// (инструменты html_page_get / html_page_set / html_page_append через
// /htmlpage/tools/call). Экран только ПОКАЗЫВАЕТ страницу в iframe —
// содержимое приходит с того же origin из /htmlpage/render/{navId}.

import { useCallback, useEffect, useState } from "react";

import { api, type NavNode } from "@/lib/api";
import { Alert, Button, Card, CardBody, Empty, Loading } from "@/components/ui";
import { IconRefresh } from "@/components/icons";
import { errorText, isForbidden, useAsync } from "@/lib/hooks";
import { useStatusLine } from "@/lib/status";
import { defineModule, type ModuleEntryProps } from "@/lib/modules";

function HtmlPageView({ navId }: ModuleEntryProps) {
  const [node, setNode] = useState<NavNode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [tick, setTick] = useState(0);
  const { loading } = useAsync(async () => {
    try {
      const next = await api.navNode(navId);
      setNode(next);
      setError(null);
      setDenied(false);
    } catch (err) {
      if (isForbidden(err)) setDenied(true);
      else setError(errorText(err));
    }
    return true;
  }, [navId]);

  // Открытая карточка HTML-страницы — контекст для инструментов чата:
  // пока экран смонтирован, ассистент знает nav_id и получает html_page_*.
  useEffect(() => {
    (globalThis as { __neurocadHtmlNavId__?: number | null }).__neurocadHtmlNavId__ = navId;
    return () => {
      (globalThis as { __neurocadHtmlNavId__?: number | null }).__neurocadHtmlNavId__ = null;
    };
  }, [navId]);

  // После ответа ассистента страница могла измениться — обновляем iframe
  // при возврате фокуса в окно (LLM правит из чата справа).
  const refresh = useCallback(() => setTick((v) => v + 1), []);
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
            <iframe
              key={tick}
              className="htmlpage-frame"
              title={node?.name ?? "HTML-страница"}
              src={`/htmlpage/render/${navId}?t=${tick}`}
              sandbox="allow-scripts allow-forms allow-modals allow-same-origin allow-top-navigation-by-user-activation"
            />
          </CardBody>
        </Card>
      ) : null}

      <p className="muted htmlpage-hint">
        Страница редактируется ассистентом в чате: напишите, например, «создай HTML-страницу с заголовком и таблицей».
      </p>
    </div>
  );
};

/** Регистрируем экран для маршрута /core/htmlpage/:navId. */
export const HtmlPageScreenModule = defineModule({
  name: "htmlpage",
  title: "HTML-страница",
  pages: {
    "/core/htmlpage/:navId": (props) => <HtmlPageView {...props} />,
  },
});

export { HtmlPageView };
