// neurocad_dev/front/src/pages/CatalogScreen.tsx
//
// Экран модуля «Каталог страниц» (/core/catalog/<navId>[/page/<pageNavId>]).
//
// Каталог — дерево-оглавление, ссылающееся на карточки «HTML-страница».
// Ручного редактора дерева нет: дерево правит агент (LLM в чате) инструментами
// catalog_* ; экран показывает выбранную страницу (htmlpage, прямо в div) и
// публикует дерево в сайдбар (Layout перехватывает левое меню: «Навигатор» +
// пункт-название каталога с деревом страниц).

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { api } from "@/lib/api";
import { Alert, Button, Card, CardBody, CardHeader, Empty, Loading } from "@/components/ui";
import { IconRefresh } from "@/components/icons";
import { errorText, isForbidden } from "@/lib/hooks";
import { useStatusLine } from "@/lib/status";
import { defineModule, type ModuleEntryProps } from "@/lib/modules";
import { HtmlPageBody } from "@/components/HtmlPageBody";
import {
  flattenCatalog,
  setCatalogSidebar,
  type CatalogBranch,
} from "@/lib/catalog";

function CatalogView({ navId, params }: ModuleEntryProps) {
  const navigate = useNavigate();
  const pageNavId = Number(params.pageNavId ?? 0) || null;
  const [title, setTitle] = useState("");
  const [tree, setTree] = useState<CatalogBranch[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [defaultPage, setDefaultPage] = useState<number | null>(null);
  // случайная страница при каждом открытии каталога (настройка модуля catalog)
  const [randomStart, setRandomStart] = useState(false);
  const [randomPick, setRandomPick] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  // HTML выбранной страницы (для div-рендера без iframe)
  const [pageHtml, setPageHtml] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await api.catalogMenu(navId);
      setTitle(data.title || "");
      setTree(data.tree?.items ?? []);
      setCanWrite(Boolean(data.canWrite));
      setDefaultPage(data.defaultNavId ?? data.tree?.defaultNavId ?? null);
      setRandomStart(Boolean(data.randomStart));
      setError(null);
      setDenied(false);
      setCatalogSidebar({
        navId,
        title: data.title || "Каталог",
        canWrite: Boolean(data.canWrite),
        tree: data.tree?.items ?? [],
        menu: data.sidebar?.items,
      });
    } catch (err) {
      if (isForbidden(err)) {
        setDenied(true);
        setError(null);
      } else {
        setError(errorText(err));
      }
      setTree([]);
      setCatalogSidebar(null);
    } finally {
      setLoading(false);
    }
  }, [navId]);

  useEffect(() => {
    void load();
  }, [load]);

  // выйдя с экрана каталога — снимаем перехват меню
  useEffect(() => {
    return () => setCatalogSidebar(null);
  }, []);

  // открытая страница каталога — контекст инструментов чата (catalog_* + html_page_*)
  useEffect(() => {
    (globalThis as { __neurocadCatalogNavId__?: number | null }).__neurocadCatalogNavId__ = navId;
    return () => {
      (globalThis as { __neurocadCatalogNavId__?: number | null }).__neurocadCatalogNavId__ = null;
    };
  }, [navId]);

  const setDefaultPageAction = useCallback(
    async (id: number | null) => {
      try {
        await api.catalogSetDefault(navId, id);
        setDefaultPage(id);
      } catch (err) {
        setError(errorText(err));
      }
    },
    [navId],
  );

  // первая страница дерева — открываем её, если в адресе ещё нет страницы
  const flat = useMemo(() => flattenCatalog(tree), [tree]);
  const firstPage = flat.find((b) => b.navId);
  // случайная страница при каждом открытии каталога (если включено в настройках модуля)
  useEffect(() => {
    if (!randomStart || pageNavId) return;
    const ids = flat.filter((b) => b.navId).map((b) => Number(b.navId));
    if (ids.length === 0) return;
    setRandomPick(ids[Math.floor(Math.random() * ids.length)]);
    // пересчитываем только при новом открытии/загрузке каталога
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [randomStart, pageNavId, tree]);
  // страница по умолчанию: из адреса → случайная (если включено) → заданная в
  // свойствах каталога → первая в дереве
  const activePage = pageNavId ?? (randomStart ? randomPick : null) ?? defaultPage ?? firstPage?.navId ?? null;

  // активная страница → её HTML (div-рендер). Перечитываем только если
  // разметка изменилась — без пересоздания узла (нет мигания при фокусе).
  const fetchPageHtml = useCallback(async (id: number) => {
    try {
      const data = await api.htmlPageDiv(id);
      const next = data.html ?? "";
      setPageHtml((prev) => (prev === next ? prev : next));
    } catch {
      /* страница могла быть удалена — оставим как есть */
    }
  }, []);
  useEffect(() => {
    if (activePage) void fetchPageHtml(activePage);
    else setPageHtml("");
  }, [activePage, fetchPageHtml]);

  // ассистент правит каталог/страницу в чате — перечитываем дерево и страницу
  const refresh = useCallback(() => {
    void load();
    if (activePage) void fetchPageHtml(activePage);
  }, [load, activePage, fetchPageHtml]);
  useEffect(() => {
    const onFocus = () => refresh();
    const onChanged = () => refresh();
    window.addEventListener("focus", onFocus);
    window.addEventListener("neurocad:htmlpage-changed", onChanged);
    window.addEventListener("neurocad:catalog-changed", onChanged);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("neurocad:htmlpage-changed", onChanged);
      window.removeEventListener("neurocad:catalog-changed", onChanged);
    };
  }, [refresh]);


  // ассистент может править и страницу каталога (html_page_*): контекст = открытая страница
  useEffect(() => {
    (globalThis as { __neurocadHtmlNavId__?: number | null }).__neurocadHtmlNavId__ = activePage ?? null;
    return () => {
      (globalThis as { __neurocadHtmlNavId__?: number | null }).__neurocadHtmlNavId__ = null;
    };
  }, [activePage]);
  const activeBranch = flat.find((b) => b.navId === activePage);
  const openPage = useCallback(
    (id: number) => navigate(`/core/catalog/${navId}/page/${id}`),
    [navigate, navId],
  );

  // Строка контекста в статусбаре: каталог · страница · число страниц
  const pagesCount = flat.filter((b) => b.navId).length;
  useStatusLine(
    loading
      ? "Каталог страниц"
      : activeBranch
        ? `${title || "Каталог"} · ${activeBranch.title}${pagesCount ? ` · ${pagesCount} стр.` : ""}`
        : `${title || "Каталог страниц"} · ${pagesCount} стр.`,
  );

  return (
    <div className="page htmlpage-screen">
      <div className="page-head page-head--slim">
        <h1 className="page-title">{title || "Каталог страниц"}</h1>
        <div className="page-head-actions">
          {canWrite && flat.filter((b) => b.navId).length > 0 ? (
            <label className="catalog-default row" style={{ gap: 6, alignItems: "center", fontSize: 13 }}>
              <span className="muted" style={{ whiteSpace: "nowrap" }}>По умолчанию:</span>
              <select
                className="input"
                style={{ height: 30, padding: "0 8px", fontSize: 13 }}
                value={defaultPage ? String(defaultPage) : ""}
                onChange={(e) => void setDefaultPageAction(e.target.value ? Number(e.target.value) : null)}
                title="Какая страница открывается при входе в каталог"
              >
                <option value="">Первая в дереве</option>
                {flat
                  .filter((b) => b.navId)
                  .map((b) => (
                    <option key={b.navId} value={String(b.navId)}>
                      {b.title}
                    </option>
                  ))}
              </select>
            </label>
          ) : null}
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
      {!denied && loading ? (
        <Card>
          <CardBody>
            <Loading label="Загрузка каталога…" />
          </CardBody>
        </Card>
      ) : null}

      {!denied && !loading && !error && flat.length === 0 ? (
        <Card>
          <CardBody>
            <Empty
              title="Каталог пуст"
              description="Попросите ассистента в чате: «создай каталог страниц из папки …» или «добавь страницу …»."
            />
          </CardBody>
        </Card>
      ) : null}

      {!denied && !loading && activePage ? (
        <Card className="htmlpage-card">
          <CardHeader
            title={activeBranch?.title || "Страница"}
            aside={
              <Link className="btn btn-sm" to={`/core/htmlpage/${activePage}`}>
                Открыть карточку
              </Link>
            }
          />
          <CardBody className="htmlpage-frame-wrap">
            <HtmlPageBody html={pageHtml} />
          </CardBody>
        </Card>
      ) : null}

      {!denied && !loading && flat.length > 0 && !activePage ? (
        <Card>
          <CardBody className="stack-sm">
            <div className="muted">Выберите страницу в дереве каталога слева (или попросите ассистента добавить страницы).</div>
            {flat
              .filter((b) => b.navId)
              .map((b) => (
                <Button key={b.navId} size="sm" onClick={() => openPage(b.navId as number)}>
                  {b.title}
                </Button>
              ))}
          </CardBody>
        </Card>
      ) : null}

      <p className="muted htmlpage-hint">
        Дерево каталога правится ассистентом в чате (например, «создай каталог из папки Документация»).
      </p>
    </div>
  );
}

export const CatalogScreenModule = defineModule({
  name: "catalog",
  title: "Каталог страниц",
  pages: {
    "/core/catalog/:navId": (props) => <CatalogView {...props} />,
    "/core/catalog/:navId/page/:pageNavId": (props) => <CatalogView {...props} />,
  },
});

export { CatalogView };
