// neurocad_dev/front/src/pages/LandingPageScreen.tsx
//
// Экран посадочной страницы (/htmlpage/p/<slug>) внутри SPA-оболочки:
// Layout (левое меню посадочных + чат справа) + iframe с HTML-страницей
// (/htmlpage/render/<nav_id>). Адрес страницы — под префиксом модуля
// htmlpage; сама карточка — «HTML-страница» со slug.

import { useCallback, useEffect, useMemo, useState } from "react";

import { api, type NavNode } from "@/lib/api";
import { Alert, Card, CardBody, Empty, Loading } from "@/components/ui";
import { errorText, isForbidden } from "@/lib/hooks";
import { useStatusLine } from "@/lib/status";
import { defineModule, type ModuleEntryProps } from "@/lib/modules";
import { useModuleAgent } from "@/lib/moduleAgent";

type LandingInfo = { slug: string; navId: number; title: string; url: string; renderUrl: string };

function LandingView({ params }: ModuleEntryProps) {
  const slug = String(params.slug ?? "").replace(/^\/+|\/+$/g, "");
  const [info, setInfo] = useState<LandingInfo | null>(null);
  const [node, setNode] = useState<NavNode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    if (!slug) {
      setError("Страница не найдена");
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await api.landingOne(slug);
      setInfo(data);
      setError(null);
      setDenied(false);
      try {
        setNode(await api.navNode(data.navId));
      } catch {
        setNode(null);
      }
    } catch (err) {
      if (isForbidden(err)) setDenied(true);
      else setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  // страница правится ассистентом в чате — обновляем iframe по возврату фокуса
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

  useStatusLine(denied ? "Нет доступа" : node ? `Сайт assistent-ai.ru · ${node.name}` : "Сайт assistent-ai.ru");

  // Агент чата — экземпляра (карточки htmlpage со slug), а не модуля:
  // приветствие и промпт берутся из config.agent карточки, поэтому у разных
  // посадочных — свои агенты чата. После первого сообщения пользователя
  // открывается модуль assistent-ai.ru (config.agent.openModulePath), где уже
  // видны сообщение и ответ модели.
  const agentCfg = useMemo(() => {
    const raw = (node?.config as { agent?: Record<string, unknown> } | undefined)?.agent;
    return raw && typeof raw === "object" ? raw : {};
  }, [node?.config]);
  const instAgent = useMemo(() => {
    if (!info) return null;
    const prompt = String(agentCfg.prompt ?? "");
    const greeting = String(agentCfg.greeting ?? "");
    const hint = String(agentCfg.hint ?? "");
    const openPath = String(agentCfg.openModulePath ?? "");
    return {
      module: "htmlpage",
      instance: `htmlpage:${info.navId}`,
      title: node?.name ?? info.title,
      prompt,
      greeting,
      hint,
      openModulePath: openPath || undefined,
      tools: [],
      runTool: async () => ({ content: JSON.stringify({ error: "Инструмент не используется" }), is_error: true }),
    };
  }, [info, node?.name, agentCfg]);
  useModuleAgent(instAgent);

  return (
    <div className="page htmlpage-screen landing-screen">
      {denied ? (
        <Card>
          <CardBody>
            <Empty title="Нет доступа к странице" description="Страница закрыта для вас." />
          </CardBody>
        </Card>
      ) : null}
      {error && !denied ? <Alert kind="error">{error}</Alert> : null}
      {loading && !info && !error && !denied ? (
        <Card>
          <CardBody>
            <Loading label="Загрузка страницы…" />
          </CardBody>
        </Card>
      ) : null}
      {!denied && info ? (
        <Card className="htmlpage-card">
          <CardBody className="htmlpage-frame-wrap">
            <iframe
              key={`${info.navId}-${tick}`}
              className="htmlpage-frame"
              title={info.title || "Страница"}
              src={`${info.renderUrl}?t=${tick}`}
              sandbox="allow-scripts allow-forms allow-modals allow-same-origin"
            />
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

/** Маршрут посадочной: /htmlpage/p/<slug>. */
export const LandingPageScreenModule = defineModule({
  // имя отдельное от "htmlpage": иначе заголовок модуля перекрыл бы
  // «HTML-страница» (titles хранятся по имени модуля)
  name: "assistent-site",
  title: "Сайт assistent-ai.ru",
  pages: {
    "/htmlpage/p/:slug": (props) => <LandingView {...props} />,
  },
});

export { LandingView };
