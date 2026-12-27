// neurocad_dev/front/src/pages/CatalogScreen.tsx
//
// Экран модуля «Каталог страниц» (/core/catalog/<navId>[/page/<pageNavId>]).
//
// Каталог — дерево-оглавление, ссылающееся на карточки «HTML-страница».
// Ручного редактора дерева нет: дерево правит агент (LLM в чате) инструментами
// catalog_* ; экран показывает выбранную страницу блога (прямо в div) и
// публикует дерево в сайдбар (Layout перехватывает левое меню: «Навигатор» +
// пункт-название каталога с деревом страниц).

import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/lib/auth";

import { api, type CatalogEntry } from "@/lib/api";
import { Alert, Button, Card, CardBody, Empty, Loading } from "@/components/ui";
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
  const { isAdmin } = useAuth();
  const pageNavId = Number(params.pageNavId ?? 0) || null;
  const [title, setTitle] = useState("");
  const [tree, setTree] = useState<CatalogBranch[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [defaultPage, setDefaultPage] = useState<number | null>(null);
  // случайная страница при каждом открытии каталога (настройка модуля catalog)
  const [randomStart, setRandomStart] = useState(false);
  const [randomPick, setRandomPick] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  // «Страничный режим» (config.paged экземпляра): каталог — список статей
  // карточками с обложками, поиском и пагинацией (как блог assistent-ai.ru)
  const [paged, setPaged] = useState(false);
  const [description, setDescription] = useState("");
  const [entries, setEntries] = useState<CatalogEntry[]>([]);
  const [query, setQuery] = useState("");
  const [pageNo, setPageNo] = useState(1);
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
      setPaged(Boolean(data.paged));
      setDescription(data.description || "");
      setEntries(data.entries ?? []);
      setError(null);
      setDenied(false);
      // страничный режим: у статьи есть ЧПУ (/blog/<slug>) — старый адрес
      // /core/catalog/<id>/page/<pageId> ведём туда же
      if (data.paged && pageNavId) {
        const hit = (data.entries ?? []).find((e) => e.navId === pageNavId);
        if (hit?.slug) {
          navigate(`/blog/${hit.slug}`, { replace: true });
          return;
        }
      }
      setCatalogSidebar({
        navId,
        title: data.title || "Каталог",
        canWrite: Boolean(data.canWrite),
        tree: data.tree?.items ?? [],
        menu: data.sidebar?.items,
      });
    } catch (err) {
      if (isForbidden(err)) {
        // не-админу чужой каталог не показываем (и «Нет доступа» тоже) — в навигатор
        if (!isAdmin) {
          navigate("/", { replace: true });
          return;
        }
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
  }, [navId, pageNavId, navigate]);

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
  // страница по умолчанию: из адреса → случайная (если включено у
  // экземпляра) → заданная в свойствах каталога → первая в дереве.
  // Каталог всегда открывает страницу из своей папки (первую или случайную),
  // в т.ч. в «страничном» режиме — список показывается только по кнопке.
  const activePage = pageNavId
    ? pageNavId
    : ((randomStart ? randomPick : null) ?? defaultPage ?? firstPage?.navId ?? null);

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
  // страничный режим: +1 просмотр открытой статьи (счётчик «N просмотров»)
  useEffect(() => {
    if (!paged || !activePage) return;
    api.blogView(activePage).catch(() => {
      /* счётчик необязателен */
    });
  }, [paged, activePage]);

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

  // страничный режим: поиск по названию/описанию и пагинация (9 на страницу)
  const PER_PAGE = 9;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => `${e.title} ${e.description}`.toLowerCase().includes(q));
  }, [entries, query]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const currentPage = Math.min(pageNo, totalPages);
  const visible = filtered.slice((currentPage - 1) * PER_PAGE, currentPage * PER_PAGE);
  useEffect(() => {
    setPageNo(1); // новый поиск — с первой страницы
  }, [query]);
  const fmtDate = (iso: string | null): string => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const p = (n: number) => String(n).padStart(2, "0");
    return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
  };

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
      {/* Шапка каталога/статьи в контент не выводится: название каталога — в
          топбаре, активная страница — в дереве слева и в статусбаре; служебные
          действия (по умолчанию / обновить / все статьи) — в шапке только
          администратору и только когда каталог листает дерево. */}
      {canWrite && !paged && flat.filter((b) => b.navId).length > 0 ? (
        <div className="page-head page-head--slim">
          <div className="page-head-actions">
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
            <Button variant="ghost" size="sm" className="btn-icon" onClick={refresh} title="Обновить" aria-label="Обновить">
              <IconRefresh size={15} />
            </Button>
          </div>
        </div>
      ) : null}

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

      {!denied && !loading && !error && flat.length === 0 && !paged ? (
        <Card>
          <CardBody>
            <Empty
              title="Каталог пуст"
              description="Попросите ассистента в чате: «создай каталог страниц из папки …» или «добавь страницу …»."
            />
          </CardBody>
        </Card>
      ) : null}

      {!denied && !loading && paged && !pageNavId ? (
        <div className="cat-blog">
          <div className="cat-blog-search-wrap">
            <input
              className="cat-blog-search"
              placeholder="Поиск по статьям…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Поиск по статьям"
            />
          </div>

          {filtered.length === 0 ? (
            <div className="cat-blog-empty">
              {entries.length === 0 ? "Статьи скоро появятся — заходите позже." : "Ничего не найдено."}
            </div>
          ) : (
            <>
              <div className="cat-blog-grid">
                {visible.map((e) => (
                  <button
                    key={e.navId}
                    type="button"
                    className="cat-blog-card"
                    // страница со slug — открываем её ЧПУ (/blog/<slug>, напр. 20261216/011129)
                    onClick={() => (e.slug ? navigate(`/blog/${e.slug}`) : openPage(e.navId))}
                  >
                    <span className="cat-blog-card-art">
                      <img src={e.cover} alt="" loading="lazy" width={720} height={400} />
                    </span>
                    <h2>{e.title}</h2>
                    <p>{e.description}</p>
                    <div className="cat-blog-card-foot">
                      <span>{fmtDate(e.date)}</span>
                      <span>· {e.views} просмотров</span>
                    </div>
                  </button>
                ))}
              </div>

              {totalPages > 1 ? (
                <nav className="cat-blog-pager" aria-label="Страницы статей">
                  <button
                    type="button"
                    className="cat-blog-pager-btn"
                    onClick={() => setPageNo(currentPage - 1)}
                    disabled={currentPage === 1}
                  >
                    ← Назад
                  </button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1)
                    .filter((n) => n === 1 || n === totalPages || Math.abs(n - currentPage) <= 1)
                    .map((n, idx, arr) => (
                      <span key={n} style={{ display: "contents" }}>
                        {idx > 0 && arr[idx - 1] !== n - 1 ? <span className="cat-blog-pager-gap">…</span> : null}
                        <button
                          type="button"
                          className={`cat-blog-pager-num${n === currentPage ? " active" : ""}`}
                          onClick={() => setPageNo(n)}
                          aria-current={n === currentPage ? "page" : undefined}
                        >
                          {n}
                        </button>
                      </span>
                    ))}
                  <button
                    type="button"
                    className="cat-blog-pager-btn"
                    onClick={() => setPageNo(currentPage + 1)}
                    disabled={currentPage === totalPages}
                  >
                    Вперёд →
                  </button>
                </nav>
              ) : null}
              {totalPages > 1 ? (
                <p className="cat-blog-pager-info">
                  Страница {currentPage} из {totalPages} · всего статей: {filtered.length}
                </p>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {!denied && !loading && activePage ? (
        <Card className="htmlpage-card">
          <CardBody className="htmlpage-frame-wrap">
            <HtmlPageBody html={pageHtml} />
          </CardBody>
        </Card>
      ) : null}

      {!denied && !loading && flat.length > 0 && !activePage && !paged ? (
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

      {canWrite ? (
        <p className="muted htmlpage-hint">
          Дерево каталога правится ассистентом в чате (например, «создай каталог из папки Документация»).
        </p>
      ) : null}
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
