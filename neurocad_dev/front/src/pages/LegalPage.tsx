// neurocad_dev/front/src/pages/LegalPage.tsx
//
// Правовые документы подвала (/legal/:doc): политика конфиденциальности,
// пользовательское соглашение, правила, контакты.
//
// Текст документов — собственность владельца сайта: библиотека даёт каркас
// и адреса, а наполнение приходит из настроек платформы (`legal.<doc>.text`)
// или из кода проекта. Без текста страница честно пишет «документ не задан».

import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { Alert, Card, Loading } from "@/components/ui";
import { legalDoc } from "@/lib/legal";

type LegalText = { title: string; text: string };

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
    fetch(`/auth/config`, { credentials: "same-origin" })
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
      <div className="main">
        <div className="legal">
          <Alert kind="error">Документ не найден</Alert>
          <p>
            <Link to="/">На главную</Link>
          </p>
        </div>
      </div>
    );
  }

  if (state === "loading") return <Loading label="Загрузка документа…" />;

  return (
    <div className="main">
      <div className="legal">
        <h1>{body?.title}</h1>
        {body?.text ? (
          <Card className="card-pad legal-text">{body.text}</Card>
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
    </div>
  );
}
