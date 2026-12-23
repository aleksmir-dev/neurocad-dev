// neurocad_dev/front/src/pages/WebappScreen.tsx
//
// Экран карточки-экземпляра модуля «webapp» (/core/webapp/<navId>).
//
// Экземпляр webapp непрозрачен для родителя: из родительского навигатора
// видны только имя, описание и домен (если привязан). Внутрь (пользователи,
// роли, настройки, навигатор экземпляра) — только входом пользователем этого
// экземпляра: на его домене или в его разделах /core/webapp/<navId>/...
// Навигатор экземпляра здесь НЕ показывается (у родителя нет к нему доступа).
//
// Домен привязывается ТОЛЬКО к экземпляру приложения (эта карточка webapp) —
// в его свойствах, а не в свойствах карточек-модулей. Корневой суперадмин
// может «войти» в экземпляр как его суперадмин (кнопка «Войти»).

import { useState } from "react";
import { Link } from "react-router-dom";

import { api, type NavDomainInfo, type NavNode } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Alert, Badge, Button, Card, CardBody, CardHeader, Field, Loading } from "@/components/ui";
import { errorText, useAsync } from "@/lib/hooks";
import { defineModule, type ModuleEntryProps } from "@/lib/modules";

function WebappView({ navId }: ModuleEntryProps) {
  const { isAdmin, user } = useAuth();
  const [node, setNode] = useState<NavNode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [domainValue, setDomainValue] = useState("");
  const [domainInfo, setDomainInfo] = useState<NavDomainInfo | null>(null);
  const [busy, setBusy] = useState("");
  const { loading } = useAsync(async () => {
    try {
      const n = await api.navNode(navId);
      setNode(n);
      setDomainValue(n.domain ?? "");
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
    return true;
  }, [navId]);

  const domain = node?.domain && node.domainStatus === "verified" ? `https://${node.domain}` : null;
  const canEdit = !!node?.canEdit;
  // «Войти» в дочернее приложение: корневой суперадмин (не уже внутри него)
  const canEnter =
    isAdmin && navId > 0 && Number((user as { navId?: number } | null)?.navId || 0) === 0;

  async function run(name: string, fn: () => Promise<unknown>) {
    setBusy(name);
    setError(null);
    try {
      const res = (await fn()) as NavDomainInfo | undefined;
      if (res && typeof res === "object") setDomainInfo(res);
      const n = await api.navNode(navId);
      setNode(n);
      setDomainValue(n.domain ?? "");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  async function enterApp() {
    setBusy("enter");
    setError(null);
    try {
      await api.webappEnter(navId);
      window.location.assign("/?nav=1");
    } catch (err) {
      setError(errorText(err));
      setBusy("");
    }
  }

  const dns = domainInfo?.dns ?? domainInfo?.expected;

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
        <div className="stack">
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
                  <span className="muted">
                    {node.domain ? `Домен ${node.domain} — ждёт подтверждения DNS.` : "Домен не привязан."}
                  </span>
                )}
                {canEnter ? (
                  <Button size="sm" variant="primary" disabled={busy === "enter"} onClick={() => void enterApp()}>
                    {busy === "enter" ? "Вхожу…" : "Войти"}
                  </Button>
                ) : null}
              </div>
              {canEnter ? (
                <div className="muted" style={{ fontSize: 13 }}>
                  «Войти» — войти в это приложение как его суперадмин (со своим навигатором,
                  пользователями и ролями). Вернуться назад — «Выйти из приложения» в меню.
                </div>
              ) : null}
            </CardBody>
          </Card>

          {canEdit ? (
            <Card>
              <CardHeader title="Домен приложения" />
              <CardBody className="stack-sm">
                <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                  Домен 2-го/3-го уровня открывает это приложение как отдельный сайт (через Caddy).
                  Владение подтверждается TXT-записью. Домен привязывается только к приложению, а не к
                  отдельным карточкам.
                </p>
                <div className="row wrap" style={{ gap: 8, alignItems: "flex-end" }}>
                  <Field label="Домен" htmlFor="webapp-domain">
                    <input
                      id="webapp-domain"
                      className="input"
                      placeholder="app.example.ru"
                      value={domainValue}
                      onChange={(e) => setDomainValue(e.target.value)}
                    />
                  </Field>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!domainValue.trim() || busy !== ""}
                    onClick={() => void run("set", () => api.navDomainSet(node.id, domainValue.trim()))}
                  >
                    {busy === "set" ? "Сохраняю…" : "Привязать"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!node.domain || busy !== ""}
                    onClick={() => void run("check", () => api.navDomainCheck(node.id))}
                  >
                    {busy === "check" ? "Проверяю…" : "Проверить DNS"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!node.domain || busy !== ""}
                    onClick={() => void run("caddy", () => api.navDomainCaddy(node.id))}
                  >
                    Обновить Caddy
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!node.domain || busy !== ""}
                    onClick={() => void run("free", () => api.navDomainFree(node.id))}
                  >
                    {busy === "free" ? "Выдаю…" : "Бесплатный домен"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!node.domain || busy !== ""}
                    onClick={() => void run("clear", () => api.navDomainClear(node.id))}
                  >
                    Отвязать
                  </Button>
                </div>
                {node.domain ? (
                  <div className="muted" style={{ fontSize: 13 }}>
                    Текущий домен:{" "}
                    <Badge kind={node.domainStatus === "verified" ? "ok" : "warn"}>{node.domain}</Badge>{" "}
                    {node.domainStatus === "verified" ? "" : "(ожидает проверки TXT)"}
                  </div>
                ) : null}
                {dns ? (
                  <div style={{ fontSize: 13 }}>
                    Заведите TXT-запись: <code>{dns.name}</code> = <code>{dns.value}</code>
                  </div>
                ) : null}
                {domainInfo?.found?.length ? (
                  <div className="muted" style={{ fontSize: 12 }}>
                    Найдено TXT: {domainInfo.found.join(", ")}
                  </div>
                ) : null}
                {domainInfo?.caddy ? (
                  <pre style={{ fontSize: 11, whiteSpace: "pre-wrap", margin: 0 }}>
                    {JSON.stringify(domainInfo.caddy, null, 2)}
                  </pre>
                ) : null}
              </CardBody>
            </Card>
          ) : null}

          {isAdmin ? (
            <Card>
              <CardHeader title="Разделы экземпляра" />
              <CardBody className="stack-sm">
                <div className="muted">Разделы экземпляра (вход под его пользователем):</div>
                <div className="row wrap">
                  <Link className="btn btn-sm" to={`/core/webapp/${navId}/users`}>Пользователи</Link>
                  <Link className="btn btn-sm" to={`/core/webapp/${navId}/roles`}>Роли</Link>
                  <Link className="btn btn-sm" to={`/core/webapp/${navId}/settings`}>Настройки</Link>
                </div>
              </CardBody>
            </Card>
          ) : (
            <Alert kind="info">
              Это отдельное приложение со своей экосистемой. Войдите на его домене своими
              пользователями этого экземпляра — навигатор и данные родителю не видны.
            </Alert>
          )}
        </div>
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
