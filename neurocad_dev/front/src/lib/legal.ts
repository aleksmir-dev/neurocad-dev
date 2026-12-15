// neurocad_dev/front/src/lib/legal.ts
//
// Правовые документы подвала: список ссылок и «пустые» страницы-каркасы.
// Текст документов — зона владельца сайта: он приходит из настроек платформы
// (или из кода проекта), библиотека только показывает его на /legal/:doc.

export type LegalDoc = {
  doc: string;
  label: string;
};

const DOCS: LegalDoc[] = [
  { doc: "privacy", label: "Политика конфиденциальности" },
  { doc: "terms", label: "Пользовательское соглашение" },
  { doc: "rules", label: "Правила использования" },
  { doc: "contacts", label: "Контакты" },
];

export type LegalLink = { to: string; label: string };

/** Ссылки для подвала: маршрут + подпись. */
export function legalLinks(): LegalLink[] {
  return DOCS.map((item) => ({ to: `/legal/${item.doc}`, label: item.label }));
}

/** Документ по ключу из адреса (/legal/:doc). */
export function legalDoc(doc: string): LegalDoc | undefined {
  return DOCS.find((item) => item.doc === doc);
}
