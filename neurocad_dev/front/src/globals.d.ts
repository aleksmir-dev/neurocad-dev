// src/globals.d.ts
//
// Глобальные декларации для сборки фронта: замены из vite define и типы
// модулей-ассетов без собственных .d.ts (prismjs-языки, katex mhchem).

// подставляется vite define в vite.config.ts ("" в dev, "/chat" в сборке)
declare const __API_ORIGIN__: string;

declare module 'katex/contrib/mhchem';

declare module 'prismjs/components/*.min.js' {
  const content: unknown;
  export default content;
}
