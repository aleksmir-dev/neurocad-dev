// Whatever is mounted at /core/<module>/<nav_id> — a page a module registers
// with the library, e.g.
//
//   installModule({
//     name: "backups",
//     pages: { "/core/backups/:navId": BackupsPage },
//   });
//
// The library itself ships no modules, so by default this screen explains how
// to plug one in instead of showing an empty frame.
import { NavLink, useParams } from "react-router-dom";

import { modulePages } from "@/lib/modules";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui";
import { useAuth } from "@/lib/auth";

export function ModuleHostPage() {
  const { user, loading } = useAuth();
  const params = useParams();
  const pathname = window.location.pathname;
  const Page = modulePages().get(pathname);

  if (Page) return <Page params={params} />;

  const module = params.module;
  const navId = params.navId;
  return (
    <div className="page">
      <h1 className="page-title">{module ? `Модуль «${module}»` : "Модуль"}</h1>
      <Card>
        <CardHeader title="Интерфейс не установлен" />
        <CardBody className="stack-sm">
          <Alert kind="warn">
            Экземпляр карточки №{navId ?? "—"} есть, но фронтенд модуля не зарегистрирован в этой сборке.
          </Alert>
          <p className="muted" style={{ margin: 0 }}>
            Модуль подключает страницу сам — библиотека только передаёт ему <code>nav_id</code>.
            См. <code>installModule</code> в документации библиотеки.
          </p>
          <p style={{ margin: 0 }}>
            <NavLink to="/">← вернуться в каталог</NavLink>
            {!loading && !user ? (
              <>
                {" · "}
                <NavLink to="/login">войти под своей учётной записью</NavLink>
              </>
            ) : null}
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
