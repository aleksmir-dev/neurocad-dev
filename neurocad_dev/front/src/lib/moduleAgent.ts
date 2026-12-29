// neurocad_dev/front/src/lib/moduleAgent.ts
//
// Агент модуля для правого чата (ChatDock).
//
// Когда пользователь открывает экран модуля, модуль может зарегистрировать
// своего агента — и тогда правый чат «подчиняется» этому агенту: к системной
// подсказке добавляется prompt агента, в запрос уходят его инструменты, а
// вызовы исполняются через runTool. Как только экран закрыт —
// агент снимается и чат снова обычный ассистент.
//
// Модуль регистрирует агента сам (никакого хардкода имён модулей в библиотеке):
//
//   useModuleAgent({
//     module: "coder",
//     title: "Генератор кода",
//     prompt: "…когда открыт «Генератор кода», ты — его агент…",
//     tools: [{ name: "coder_task", description: "…", input_schema: {…} }],
//     runTool: async (name, input) => ({ content: JSON.stringify({ ok: true }) }),
//   });
//
// Хук держит агента, пока компонент смонтирован (экран открыт).

import { useEffect } from "react";

/** Описание инструмента агента (формат Anthropic tools). */
export type ModuleAgentTool = {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
};

/** Шаг агента для таймлайна в чате (как в Deep Code: Bash / Read / Thinking). */
export type ModuleAgentStep = {
  /** имя шага: Bash, Read, ReadImage, Thinking… */
  tool: string;
  /** подробность: команда, путь файла */
  detail?: string;
  status?: "running" | "done" | "failed";
  thinking?: boolean;
};

/** Прогресс прямого агента: текст или таймлайн шагов. */
export type ModuleAgentProgress = string | { steps: ModuleAgentStep[] };

/** Агент модуля, который забирает правый чат, пока экран модуля открыт. */
export type ModuleAgent = {
  /** имя модуля (как в nc_modules: coder, writer, …) */
  module: string;
  /**
   * ключ экземпляра модуля (например ``blog:4`` — карточка-посадочная).
   * Агент зависит от экземпляра, а не только от модуля: у разных экземпляров
   * catalog/blog могут быть разные агенты (приветствие, подсказка, промпт).
   */
  instance?: string;
  /** приветствие чата на экране экземпляра (Welcome) */
  greeting?: string;
  /** подсказка под приветствием */
  hint?: string;
  /**
   * путь модуля, куда перейти после первого сообщения пользователя в чате
   * этого экземпляра (например ``/assistent``): сообщение и ответ модели
   * открываются в полноэкранном чате модуля.
   */
  openModulePath?: string;
  /** человекочитаемое имя агента (показывается в шапке чата) */
  title?: string;
  /** системная подсказка агента (добавляется к подсказке ассистента) */
  prompt: string;
  /** инструменты, которые чат передаёт модели в этом режиме */
  tools: ModuleAgentTool[];
  /** исполнить вызов инструмента; результат уходит модели как tool_result */
  runTool: (name: string, input: Record<string, unknown>) => Promise<{ content: string; is_error?: boolean }>;
  /**
   * Прямой режим: сообщение пользователя уходит агенту **как есть** (минуя
   * LLM чата) — как в том же DeepCode/ассистенте, где запрос — это задача.
   * Чат показывает возвращённый текст как ответ ассистента.
   */
  direct?: boolean;
  /**
   * Мультичатовость в правом доке: список диалогов, «Новый чат»,
   * переименование/удаление. Нужна только тем модулям, где несколько
   * диалогов имеют смысл (например, «Генератор кода»). По умолчанию false —
   * один общий чат без переключателя.
   */
  multiChat?: boolean;
  /**
   * Прямой прогон: возвращает итоговый текст ответа. ``onProgress`` можно
   * вызывать по ходу — прогресс (текст «Думаю…» или таймлайн шагов)
   * заменяет тело сообщения в чате, пока идёт работа.
   */
  run?: (
    message: string,
    onProgress?: (progress: ModuleAgentProgress) => void,
    context?: { sessionId?: string; files?: Array<{ serverId?: string | null; name?: string; isImage?: boolean; mimeType?: string }> }
  ) => Promise<string>;
};

type Holder = { current?: ModuleAgent | null };

const KEY = "__neurocadModuleAgent__";

function holder(): Holder {
  const g = globalThis as unknown as Record<string, Holder | undefined>;
  if (!g[KEY]) g[KEY] = {};
  return g[KEY] as Holder;
}

/** Текущий агент открытого модуля (или null — обычный ассистент). */
export function activeModuleAgent(): ModuleAgent | null {
  const cur = holder().current;
  return cur && Array.isArray(cur.tools) ? cur : null;
}

/** Поставить/снять активного агента модуля. */
export function setModuleAgent(agent: ModuleAgent | null): void {
  holder().current = agent;
  try {
    window.dispatchEvent(new CustomEvent("neurocad:module-agent-changed"));
  } catch {
    /* ssr/tests */
  }
}

/**
 * Регистрирует агента модуля на время жизни экрана.
 * Если экран открыт в двух местах — побеждает последний открытый поверх.
 */
export function useModuleAgent(agent: ModuleAgent | null): void {
  useEffect(() => {
    if (!agent) return;
    setModuleAgent(agent);
    return () => {
      if (holder().current === agent) setModuleAgent(null);
    };
    // агент-объект может быть создан заново на рендере; пересоздаём при смене
    // модуля/экземпляра/заголовка (заголовок = название проекта → ChatDock его обновит)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent?.module, agent?.instance, agent?.title]);
}

/** Подписаться на смену агента (обновить заголовок чата). */
export function subscribeModuleAgent(fn: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("neurocad:module-agent-changed", fn);
  return () => window.removeEventListener("neurocad:module-agent-changed", fn);
}
