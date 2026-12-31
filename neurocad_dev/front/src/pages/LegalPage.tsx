// neurocad_dev/front/src/pages/LegalPage.tsx
//
// Правовые документы подвала (/legal/:doc): политика конфиденциальности,
// пользовательское соглашение, правила, контакты.
//
// Текст документов — собственность владельца сайта: библиотека даёт каркас
// и адреса, а наполнение приходит из настроек платформы (`legal.<doc>.text`)
// или из кода проекта. Без текста страница честно пишет «документ не задан».

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";

import { Alert, Card, Loading } from "@/components/ui";
import { legalDoc } from "@/lib/legal";

type LegalText = { title: string; text: string };

/** Ссылки в тексте правового документа: URL → <a href>, e-mail → mailto. */
const LINK_RE = /(https?:\/\/[^\s<>"']+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

function linkify(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  LINK_RE.lastIndex = 0;
  while ((m = LINK_RE.exec(text)) !== null) {
    const token = m[0];
    if (m.index > last) out.push(text.slice(last, m.index));
    const isMail = !token.startsWith("http") && token.includes("@");
    const href = isMail ? `mailto:${token}` : token;
    out.push(
      <a key={`${m.index}-${token}`} href={href} target={isMail ? undefined : "_blank"} rel={isMail ? undefined : "noopener noreferrer"}>
        {token}
      </a>,
    );
    last = m.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function LegalPage() {
  const { doc = "" } = useParams();
  const info = legalDoc(doc);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");
  const [body, setBody] = useState<LegalText | null>(null);

  useEffect(() => {
    if (!info) {
      setState("missing");
      return;
    }
    let alive = true;
    fetch(`/api/auth/config`, { credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() : null))
      .then((config: { legal?: Record<string, string> } | null) => {
        if (!alive) return;
        const text = config?.legal?.[doc] ?? "";
        setBody({ title: info.label, text });
        setState("ready");
      })
      .catch(() => alive && setState("ready"));
    return () => {
      alive = false;
    };
  }, [doc, info]);

  if (state === "missing") {
    return (
      <div className="legal">
          <Alert kind="error">Документ не найден</Alert>
          <p>
            <Link to="/">На главную</Link>
          </p>
      </div>
    );
  }

  if (state === "loading") return <Loading label="Загрузка документа…" />;

  return (
    <div className="legal">
        <h1>{body?.title}</h1>
        {body?.text ? (
          <Card className="card-pad legal-text">
            <div style={{ whiteSpace: "pre-line" }}>{linkify(body.text)}</div>
          </Card>
        ) : (
          <p>
            Текст документа не задан. Владелец сайта заполняет его в настройках платформы (группа
            «Правовые документы») — до этого страница-каркас.
          </p>
        )}
        <p>
          <Link to="/">На главную</Link>
        </p>
      </div>
  );
}
