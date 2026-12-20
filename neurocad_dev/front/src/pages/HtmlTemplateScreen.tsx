// neurocad_dev/front/src/pages/HtmlTemplateScreen.tsx
//
// Экран модуля «Шаблон HTML» (/core/htmltemplate/<navId>).
//
// Шаблон — базовый каркас страниц (шапка, типографика, слот content) с
// отдельным CSS. Редактора нет: шаблон создаёт и правит ассистент из чата
// (инструменты html_template_get / html_template_set через
// /htmltemplate/tools/call). Экран показывает шаблон в iframe
// (/htmltemplate/render/<navId>).

import { useCallback, useEffect, useState } from "react";

import { api, type NavNode } from "@/lib/api";
import { Alert, Button, Card, CardBody, Empty, Loading } from "@/components/ui";
import { IconRefresh } from "@/components/icons";
import { errorText, isForbidden, useAsync } from "@/lib/hooks";
import { useStatusLine } from "@/lib/status";
import { defineModule, type ModuleEntryProps } from "@/lib/modules";

function HtmlTemplateView({ navId }: ModuleEntryProps) {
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

  // Открытая карточка шаблона — контекст для инструментов чата.
  useEffect(() => {
    (globalThis as { __neurocadHtmlTemplateNavId__?: number | null }).__neurocadHtmlTemplateNavId__ = navId;
    return () => {
      (globalThis as { __neurocadHtmlTemplateNavId__?: number | null }).__neurocadHtmlTemplateNavId__ = null;
    };
  }, [navId]);

  const refresh = useCallback(() => setTick((v) => v + 1), []);
  useEffect(() => {
    const onFocus = () => refresh();
    const onChanged = () => refresh();
    window.addEventListener("focus", onFocus);
    window.addEventListener("neurocad:htmltemplate-changed", onChanged);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("neurocad:htmltemplate-changed", onChanged);
    };
  }, [refresh]);

  useStatusLine(
    denied ? "Нет доступа к разделу" : node ? `Шаблон HTML · ${node.name}` : "Шаблон HTML",
  );

  return (
    <div className="page htmlpage-screen">
      <div className="page-head page-head--slim">
        <h1 className="page-title">{node?.name ?? "Шаблон HTML"}</h1>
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
            <Loading label="Загрузка шаблона…" />
          </CardBody>
        </Card>
      ) : null}

      {!denied && (node || !error) ? (
        <Card className="htmlpage-card">
          <CardBody className="htmlpage-frame-wrap">
            <iframe
              key={tick}
              className="htmlpage-frame"
              title={node?.name ?? "Шаблон HTML"}
              src={`/htmltemplate/render/${navId}?t=${tick}`}
              sandbox="allow-scripts allow-forms allow-modals allow-same-origin allow-top-navigation-by-user-activation"
            />
          </CardBody>
        </Card>
      ) : null}

      <p className="muted htmlpage-hint">
        Шаблон редактируется ассистентом в чате: напишите, например, «создай шаблон HTML статьи со слотом content».
      </p>
    </div>
  );
}

/** Регистрируем экран для маршрута /core/htmltemplate/:navId. */
export const HtmlTemplateScreenModule = defineModule({
  name: "htmltemplate",
  title: "Шаблон HTML",
  pages: {
    "/core/htmltemplate/:navId": (props) => <HtmlTemplateView {...props} />,
  },
});

export { HtmlTemplateView };
