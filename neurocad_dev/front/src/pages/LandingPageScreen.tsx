// neurocad_dev/front/src/pages/LandingPageScreen.tsx
//
// Экран посадочной страницы (/blog/p/<slug>) внутри SPA-оболочки:
// Layout (левое меню посадочных + чат справа) + HTML-страница прямо в div
// (HtmlPageBody, без iframe). Адрес страницы — под префиксом модуля
// blog; сама карточка — «Блог» со slug.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { api, type NavNode } from "@/lib/api";
import { Alert, Card, CardBody, Empty, Loading } from "@/components/ui";
import { errorText, isForbidden } from "@/lib/hooks";
import { useStatusLine } from "@/lib/status";
import { defineModule, type ModuleEntryProps } from "@/lib/modules";
import { useModuleAgent } from "@/lib/moduleAgent";
import { HtmlPageBody } from "@/components/HtmlPageBody";
import { setCatalogSidebar } from "@/lib/catalog";

type LandingInfo = { slug: string; navId: number; title: string; url: string; renderUrl: string; html?: string };

function LandingView({ params }: ModuleEntryProps) {
  const slug = String(params.slug ?? "").replace(/^\/+|\/+$/g, "");
  const navigate = useNavigate();
  const [info, setInfo] = useState<LandingInfo | null>(null);
  // случайная посадочная при каждом открытии каталога (настройка модуля catalog)
  const [redirecting, setRedirecting] = useState(false);
  const [node, setNode] = useState<NavNode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  // HTML страницы для div-рендера (HtmlPageBody); обновляем только если изменился
  const [html, setHtml] = useState("");

  const load = useCallback(async () => {
    if (!slug) {
      setError("Страница не найдена");
      setLoading(false);
      return;
    }
    setLoading(true);
    setInfo(null);
    setHtml("");
    try {
      const data = await api.landingOne(slug);
      setInfo(data);
      setHtml(data.html ?? "");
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

  // при смене slug (переход на случайную посадочную) сбрасываем заглушку
  useEffect(() => {
    setRedirecting(false);
  }, [slug]);

  // Страница входит в каталог (напр. статья «Блога»): показываем его левое
  // меню (дерево страниц / меню из настроек каталога), как на экране каталога.
  useEffect(() => {
    const navId = info?.navId;
    if (!navId) return;
    let alive = true;
    api
      .catalogLookup(navId)
      .then(async (res) => {
        if (!alive) return;
        const cid = res.catalogNavId ?? null;
        if (!cid) return;
        try {
          const data = await api.catalogMenu(cid);
          if (!alive) return;
          setCatalogSidebar({
            navId: cid,
            title: data.title || "Каталог",
            canWrite: Boolean(data.canWrite),
            tree: data.tree?.items ?? [],
            menu: data.sidebar?.items,
          });
        } catch {
          /* меню каталога необязательно */
        }
      })
      .catch(() => {
        /* каталог не найден — обычное меню */
      });
    return () => {
      alive = false;
      setCatalogSidebar(null);
    };
  }, [info?.navId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Настройка модуля «Каталог страниц»: случайная страница при каждом открытии.
  // Если открыта главная посадочная (default) — уводим на случайную из списка.
  useEffect(() => {
    if (!slug) return;
    let alive = true;
    api
      .landingList()
      .then((res) => {
        if (!alive || !res.randomStart) return;
        const items = res.items ?? [];
        // defaultSlug — только «главная» посадочная (slug landing); если её нет,
        // случайный старт не срабатывает (иначе случайно уводило бы с page-1)
        const def = res.defaultSlug ?? null;
        if (!def || slug !== def || items.length < 2) return;
        const others = items.filter((it) => it.slug !== slug);
        const pick = others[Math.floor(Math.random() * others.length)] ?? items[0];
        if (pick?.slug) {
          setRedirecting(true);
          navigate(`/blog/p/${encodeURIComponent(pick.slug)}`, { replace: true });
        }
      })
      .catch(() => {
        /* список недоступен — покажем запрошенную страницу */
      });
    return () => {
      alive = false;
    };
  }, [slug, navigate]);

  // страница правится ассистентом в чате — перечитываем HTML по возврату фокуса.
  // Без пересоздания узла: если разметка не изменилась — ничего не трогаем
  // (раньше iframe пересоздавался и статья «мигала» при каждом фокусе).
  const refresh = useCallback(() => {
    if (!slug) return;
    api
      .landingOne(slug)
      .then((data) => {
        setInfo(data);
        setHtml((prev) => (prev === (data.html ?? "") ? prev : data.html ?? ""));
      })
      .catch(() => {
        /* необязательно: оставляем показанное */
      });
  }, [slug]);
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

  useStatusLine(denied ? "Нет доступа" : node ? `Что я умею · ${node.name}` : "Что я умею");

  // Агент чата — экземпляра (карточки blog со slug), а не модуля:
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
      module: "blog",
      instance: `blog:${info.navId}`,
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
      {redirecting && !info && !error && !denied ? (
        <Card>
          <CardBody>
            <Loading label="Открываем случайную страницу…" />
          </CardBody>
        </Card>
      ) : null}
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
            <HtmlPageBody html={html} />
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

/** Маршрут посадочной: /blog/p/<slug>. */
export const LandingPageScreenModule = defineModule({
  // имя отдельное от "blog": иначе заголовок модуля перекрыл бы
  // «Блог» (titles хранятся по имени модуля)
  name: "assistent-site",
  title: "Что я умею",
  pages: {
    "/blog/p/:slug*": (props) => <LandingView {...props} />,
  },
});

export { LandingView };
