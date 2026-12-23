// neurocad_dev/front/src/pages/ModulesPage.tsx
//
// Пункт меню «Модули»: каталог модулей платформы и их экранов.
//
// Что видно:
//   • суперадмину — все модули из /core/modules (название, описание, версия,
//     присутствует ли в коде; встроенные помечены бейджем «библиотека»),
//     с фильтром «Все / Библиотека neurocad-dev / Сторонние» и ссылкой
//     «Создать карточку» в Навигатор для модулей-страниц (blog);
//   • остальным — модули их ролей из /api/menu (то, что реально доступно).
//
// Карточка-экземпляр модуля создаётся в Навигаторе: модуль — класс,
// карточка — его объект. Здесь только обзор и быстрый переход к карточкам.

import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { api, type ModuleInfo } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Alert, Badge, Button, Card, CardBody, Empty, Loading } from "@/components/ui";
import { errorText } from "@/lib/hooks";

type MenuItem = { key: string; title: string; path: string; icon?: string };

type Row = {
  name: string;
  title: string;
  description?: string | null;
  version?: string;
  present?: boolean;
  builtin?: boolean;
};

type Filter = "all" | "library" | "third";

/** Модули, экран которых — страница (карточка открывает её). */
const PAGE_MODULES: Record<string, string> = {
  blog: "Страницы статей: создаёт и правит ассистент в чате",
};

/** Подписи встроенных модулей библиотеки, если описание не пришло. */
const BUILTIN_LABELS: Record<string, string> = {
  webapp: "Приложение целиком: навигатор, пользователи, роли, настройки, вход",
  blog: "Страницы статей: создаёт и правит ассистент в чате",
  catalog: "Дерево страниц (оглавление): ссылается на карточки «Блог»; правка — агентом из чата",
  htmltemplate: "Базовый HTML-шаблон страниц: шапка, типографика и слот для содержимого",
};

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "Все" },
  { key: "library", label: "Библиотека neurocad-dev" },
  { key: "third", label: "Сторонние" },
];

/** Выбранный фильтр помним в браузере — после F5 восстанавливается. */
const FILTER_STORAGE_KEY = "nc.modules.filter.v1";

function readFilter(): Filter {
  try {
    const raw = window.localStorage.getItem(FILTER_STORAGE_KEY);
    if (raw === "all" || raw === "library" || raw === "third") return raw;
  } catch {
    /* localStorage недоступен — фильтр по умолчанию */
  }
  return "all";
}

function saveFilter(value: Filter): void {
  try {
    window.localStorage.setItem(FILTER_STORAGE_KEY, value);
  } catch {
    /* не сохранилось — не страшно */
  }
}

export function ModulesPage() {
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>(readFilter);
  useEffect(() => {
    saveFilter(filter);
  }, [filter]);

  const load = useCallback(async () => {
    setError(null);
    try {
      if (isAdmin) {
        const rows: ModuleInfo[] = await api.coreModules();
        setItems(
          rows.map((r) => ({
            name: r.name,
            title: r.title || r.name,
            description: r.description,
            version: r.version,
            present: r.isPresent,
            builtin: !!r.isBuiltin,
          })),
        );
      } else {
        const menu = await api.menu();
        const mods: MenuItem[] = (menu.items ?? []).filter((i) => i.key !== "navigator");
        setItems(mods.map((i) => ({ name: i.key, title: i.title, description: PAGE_MODULES[i.key] ?? "" })));
      }
    } catch (err) {
      setError(errorText(err));
    }
  }, [isAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = (items ?? []).filter((m) => {
    if (!isAdmin || filter === "all") return true;
    return filter === "library" ? !!m.builtin : !m.builtin;
  });

  return (
    <div className="page modules-page">
      {/* Фильтр закреплён: прокручиваются только карточки ниже */}
      {isAdmin && items && items.length > 0 ? (
        <div className="modules-filter">
          <div className="tabs" role="tablist" aria-label="Фильтр модулей">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={filter === f.key}
                className={`tab${filter === f.key ? " active" : ""}`}
                onClick={() => {
                  setFilter(f.key);
                  saveFilter(f.key);
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="modules-scroll">
        {error ? <Alert kind="error">{error}</Alert> : null}
        {!items && !error ? (
          <Card>
            <CardBody>
              <Loading label="Загрузка модулей…" />
            </CardBody>
          </Card>
        ) : null}
        {items && items.length === 0 && !error ? (
          <Card>
            <CardBody>
              <Empty
                title="Модулей пока нет"
                description="Модули появляются, когда их подключает проект или библиотека."
              />
            </CardBody>
          </Card>
        ) : null}
        {items && items.length > 0 && shown.length === 0 ? (
          <Card>
            <CardBody>
              <Empty title="В этом фильтре модулей нет" description="Выберите другой фильтр." />
            </CardBody>
          </Card>
        ) : null}
        {items && shown.length > 0 ? (
          <div className="modules-grid">
            {shown.map((m) => (
              <Card key={m.name} className="module-card">
                <div className="card-header module-card-head">
                  <div className="module-card-head-row">
                    <span className="card-title module-card-name">{m.title}</span>
                    {m.version ? <span className="faint module-card-ver">v{m.version}</span> : null}
                  </div>
                  <div className="module-card-badges">
                    {m.builtin ? <Badge kind="accent">библиотека</Badge> : null}
                    {m.present === false ? <Badge kind="warn">нет в коде</Badge> : null}
                  </div>
                </div>
                <CardBody className="stack-sm">
                  <div className="muted">
                    {m.description ||
                      (m.builtin ? BUILTIN_LABELS[m.name] : PAGE_MODULES[m.name]) ||
                      "Модуль платформы."}
                  </div>
                  <div className="module-card-foot">
                    <code className="faint">{m.name}</code>
                    {m.name === "blog" && isAdmin ? (
                      <Button size="sm" variant="primary" onClick={() => navigate("/", { state: { createModule: "blog" } })}>
                        Создать карточку
                      </Button>
                    ) : null}
                  </div>
                </CardBody>
              </Card>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
