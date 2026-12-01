// neurocad_dev/front/src/pages/ModuleHostPage.tsx

// The screen of whatever module was opened at /core/<module>/<navId>.
//
// A module plugs its screen in by itself (see lib/modules.ts): either an
// `front/entry.tsx` inside its folder, or a bundle served at /ui/<name>.js.
// Nothing here knows module names — this page only asks the registry whether
// the current path belongs to someone.
import { NavLink, useLocation, useParams } from "react-router-dom";

import { matchModulePage, renderEntry } from "@/lib/modules";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui";
import { useAuth } from "@/lib/auth";

export function ModuleHostPage() {
  const { user, loading } = useAuth();
  const params = useParams();
  const location = useLocation();
  const match = matchModulePage(location.pathname);

  if (match) return renderEntry(match);

  const module = params.module;
  const navId = params.navId;
  return (
    <div className="page">
      <h1 className="page-title">{module ? `Модуль «${module}»` : "Модуль"}</h1>
      <Card>
        <CardHeader title="Экран модуля не подключён" />
        <CardBody className="stack-sm">
          <Alert kind="warn">
            Карточка №{navId ?? "—"} открыта, но интерфейс модуля «{module}» не найден в сборке.
          </Alert>
          <p className="muted" style={{ margin: 0 }}>
            Положите экран рядом с кодом модуля — <code>app/core/{module}/front/entry.tsx</code> — и
            пересоберите интерфейс. Реестров править не нужно: экран регистрирует себя сам.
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
