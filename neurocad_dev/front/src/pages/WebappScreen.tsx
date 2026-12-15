// neurocad_dev/front/src/pages/WebappScreen.tsx
//
// Экран карточки-экземпляра модуля «webapp» (/core/webapp/<navId>).
//
// Экземпляр webapp непрозрачен для родителя: из родительского навигатора
// видны только имя, описание и домен (если привязан). Внутрь (пользователи,
// роли, настройки, навигатор экземпляра) — только входом пользователем этого
// экземпляра: на его домене или в его разделах /core/webapp/<navId>/...
// Навигатор экземпляра здесь НЕ показывается (у родителя нет к нему доступа).

import { useState } from "react";
import { Link, useParams } from "react-router-dom";

import { api, type NavNode } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Alert, Badge, Button, Card, CardBody, CardHeader, Loading } from "@/components/ui";
import { errorText, useAsync } from "@/lib/hooks";
import { defineModule, type ModuleEntryProps } from "@/lib/modules";

function WebappView({ navId }: ModuleEntryProps) {
  const { isAdmin } = useAuth();
  const [node, setNode] = useState<NavNode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { loading } = useAsync(async () => {
    try {
      setNode(await api.navNode(navId));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
    return true;
  }, [navId]);

  const [busy, setBusy] = useState(false);
  const domain = node?.domain && node.domainStatus === "verified" ? `https://${node.domain}` : null;

  async function takeFreeDomain() {
    if (!node) return;
    setBusy(true);
    setError(null);
    try {
      await api.navDomainFree(node.id);
      setNode(await api.navNode(node.id));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-head page-head--slim">
        <h1 className="page-title">{node?.name ?? "WebApp"}</h1>
      </div>
      {error ? <Alert kind="error">{error}</Alert> : null}
      {loading && !node && !error ? (
        <Card>
          <CardBody>
            <Loading label="Загрузка…" />
          </CardBody>
        </Card>
      ) : null}
      {node ? (
        <Card>
          <CardHeader
            title={
              <span className="module-card-title">
                {node.name}
                <Badge kind="accent">webapp</Badge>
              </span>
            }
          />
          <CardBody className="stack-sm">
            {node.description ? <div className="muted">{node.description}</div> : null}
            <div className="row wrap" style={{ gap: 8 }}>
              {domain ? (
                <a href={domain} className="btn btn-sm" target="_blank" rel="noreferrer">
                  Открыть {node.domain}
                </a>
              ) : (
                <>
                  <span className="muted">Домен не привязан.</span>
                  <Button size="sm" variant="primary" disabled={busy} onClick={() => void takeFreeDomain()}>
                    {busy ? "Привязываем…" : "Получить бесплатный домен"}
                  </Button>
                </>
              )}
            </div>
            {isAdmin ? (
              <div className="stack-sm">
                <div className="muted">Разделы экземпляра (вход под его пользователем):</div>
                <div className="row wrap">
                  <Link className="btn btn-sm" to={`/core/webapp/${navId}/users`}>Пользователи</Link>
                  <Link className="btn btn-sm" to={`/core/webapp/${navId}/roles`}>Роли</Link>
                  <Link className="btn btn-sm" to={`/core/webapp/${navId}/settings`}>Настройки</Link>
                </div>
              </div>
            ) : (
              <Alert kind="info">
                Это отдельное приложение со своей экосистемой. Войдите на его домене своими
                пользователями этого экземпляра — навигатор и данные родителю не видны.
              </Alert>
            )}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

export const WebappScreenModule = defineModule({
  name: "webapp",
  title: "WebApp",
  pages: {
    "/core/webapp/:navId": (props) => <WebappView {...props} />,
  },
});

export { WebappView };
