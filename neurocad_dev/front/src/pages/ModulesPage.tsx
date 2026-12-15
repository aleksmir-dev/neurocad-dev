// neurocad_dev/front/src/pages/ModulesPage.tsx
//
// Пункт меню «Модули»: каталог модулей платформы и их экранов.
//
// Что видно:
//   • суперадмину — все модули из /core/modules (название, описание, версия,
//     присутствует ли в коде), со ссылкой «Создать карточку» в Навигатор для
//     модулей-страниц (htmlpage);
//   • остальным — модули их ролей из /api/menu (то, что реально доступно).
//
// Карточка-экземпляр модуля создаётся в Навигаторе: модуль — класс,
// карточка — его объект. Здесь только обзор и быстрый переход к карточкам.

import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { api, type ModuleInfo } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Alert, Badge, Button, Card, CardBody, CardHeader, Empty, Loading } from "@/components/ui";
import { errorText } from "@/lib/hooks";

type MenuItem = { key: string; title: string; path: string; icon?: string };

/** Модули, экран которых — страница (карточка открывает её). */
const PAGE_MODULES: Record<string, string> = {
  htmlpage: "Страница создаётся и правится ассистентом в чате",
};

export function ModulesPage() {
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<{ name: string; title: string; description?: string | null; version?: string; present?: boolean }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <div className="page">
      <div className="page-head page-head--slim">
        <h1 className="page-title">Модули</h1>
      </div>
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
      {items && items.length > 0 ? (
        <div className="modules-grid">
          {items.map((m) => (
            <Card key={m.name} className="module-card">
              <CardHeader
                title={
                  <span className="module-card-title">
                    {m.title}
                    {m.name === "htmlpage" ? <Badge kind="accent">библиотека</Badge> : null}
                    {m.present === false ? <Badge kind="warn">нет в коде</Badge> : null}
                  </span>
                }
                aside={m.version ? <span className="faint">v{m.version}</span> : undefined}
              />
              <CardBody className="stack-sm">
                <div className="muted">
                  {m.description || PAGE_MODULES[m.name] || "Модуль платформы."}
                </div>
                <div className="module-card-foot">
                  <code className="faint">{m.name}</code>
                  {m.name === "htmlpage" && isAdmin ? (
                    <Button size="sm" variant="primary" onClick={() => navigate("/", { state: { createModule: "htmlpage" } })}>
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
  );
}
