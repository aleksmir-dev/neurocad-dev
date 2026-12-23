// neurocad_dev/front/src/pages/DomainsPage.tsx
//
// Раздел «Домены» в меню приложения (суперадмин):
//   1) настройки Caddy (caddy.* — как Caddy видит домены: Admin API, upstream,
//      apex, caddyfile);
//   2) список экземпляров-приложений (карточки module=webapp) с их доменами —
//      привязка домена к конкретному приложению происходит в его окне
//      (/core/webapp/<id>), здесь — сводка и ссылка «Открыть».
//
// Домен привязывается ТОЛЬКО к приложению (экземпляру webapp), не к карточкам.

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { api } from "@/lib/api";
import type { NavNode } from "@/lib/api";
import { Alert, Badge, Card, CardBody, CardHeader, Loading } from "@/components/ui";
import { errorText } from "@/lib/hooks";
import { SectionSettingsPage } from "./SettingsSectionsPage";

function flatten(nodes: NavNode[], depth: number, out: { node: NavNode; depth: number }[] = []) {
  for (const n of nodes) {
    out.push({ node: n, depth });
    if (n.children?.length) flatten(n.children, depth + 1, out);
  }
  return out;
}

export function DomainsPage() {
  const [apps, setApps] = useState<{ node: NavNode; depth: number }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .navTree("personal")
      .then((tree) => {
        const all = flatten(tree.items ?? [], 0);
        setApps(all.filter((x) => x.node.module === "webapp"));
        setError(null);
      })
      .catch((err) => setError(errorText(err)));
  }, []);

  return (
    <div className="stack">
      <Card className="settings-card">
        <CardHeader title="Приложения и их домены" />
        <CardBody className="stack-sm">
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Домен привязывается только к приложению (экземпляру webapp) — в окне приложения. Ниже — все
            приложения и их домены.
          </p>
          {error ? <Alert kind="error">{error}</Alert> : null}
          {!apps && !error ? <Loading label="Загрузка…" /> : null}
          {apps && apps.length === 0 ? (
            <div className="muted">Приложений пока нет — создайте карточку модуля WebApp в Навигаторе.</div>
          ) : null}
          {apps && apps.length > 0 ? (
            <div className="stack-sm">
              {apps.map(({ node }) => (
                <div key={node.id} className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 600 }}>{node.name}</span>
                  {node.domain ? (
                    <Badge kind={node.domainStatus === "verified" ? "ok" : "warn"}>{node.domain}</Badge>
                  ) : (
                    <span className="muted">домен не привязан</span>
                  )}
                  <Link className="btn btn-sm" to={`/core/webapp/${node.id}`}>
                    Открыть
                  </Link>
                </div>
              ))}
            </div>
          ) : null}
        </CardBody>
      </Card>

      <SectionSettingsPage
        section="domains"
        hint="Caddy — как сервис видит домены приложений (Admin API, upstream, apex, caddyfile). Домены к приложениям привязываются в окне приложения."
      />
    </div>
  );
}
