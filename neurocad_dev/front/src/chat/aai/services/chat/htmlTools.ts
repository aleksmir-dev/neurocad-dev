// neurocad_dev/front/src/chat/aai/services/chat/htmlTools.ts
//
// Клиентские инструменты модуля «HTML-страница» для ассистента:
//   • модель вызывает html_page_get / html_page_set / html_page_append;
//   • клиент исполняет их через POST /htmlpage/tools/call (права проверяет сервер);
//   • результат возвращается модели как tool_result, и она продолжает ответ.
//
// Инструменты подключаются только когда открыта карточка HTML-страницы
// (глобал __neurocadHtmlNavId__ ставит экран модуля) — в обычном чате
// каталога их нет.
//
// Формат описаний — Anthropic tools (как у клиентских инструментов API).

export type ClientToolDef = {
  name: string
  description: string
  input_schema: { type: 'object'; properties: Record<string, unknown>; required?: string[] }
}

/** id карточки HTML-страницы, открытой на экране (ставит HtmlPageScreen). */
export function activeHtmlNavId(): number | null {
  const raw = (globalThis as { __neurocadHtmlNavId__?: number | null }).__neurocadHtmlNavId__
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : null
}

export function htmlPageTools(): ClientToolDef[] {
  if (activeHtmlNavId() === null) return []
  return [
    {
      name: 'html_page_get',
      description:
        'Прочитать текущую HTML-страницу карточки модуля «HTML-страница». Возвращает title и html (или пустую строку, если страницы ещё нет).',
      input_schema: {
        type: 'object',
        properties: {
          page_id: { type: 'string', description: "id страницы, по умолчанию 'index'" },
        },
      },
    },
    {
      name: 'html_page_set',
      description:
        'Создать или заменить HTML-страницу карточки (полный HTML-документ: <!DOCTYPE html>…). Используй, чтобы создать страницу или полностью переписать её.',
      input_schema: {
        type: 'object',
        properties: {
          page_id: { type: 'string', description: "id страницы, по умолчанию 'index'" },
          title: { type: 'string', description: 'Заголовок страницы' },
          html: { type: 'string', description: 'HTML-документ целиком' },
        },
        required: ['html'],
      },
    },
    {
      name: 'html_page_append',
      description: 'Дописать HTML-фрагмент в конец страницы карточки (перед </body>, если тег есть).',
      input_schema: {
        type: 'object',
        properties: {
          page_id: { type: 'string', description: "id страницы, по умолчанию 'index'" },
          html: { type: 'string', description: 'Фрагмент HTML для добавления' },
        },
        required: ['html'],
      },
    },
  ]
}

/** Системная подсказка про инструменты, когда открыта HTML-страница. */
export function htmlPagePrompt(): string {
  if (activeHtmlNavId() === null) return ''
  return (
    '\n\nСейчас пользователь открыл карточку модуля «HTML-страница». ' +
    'Чтобы создать или изменить страницу, вызывай инструменты html_page_set / html_page_append / html_page_get. ' +
    'Ты умеешь создавать страницы сам — не проси пользователя написать HTML вручную. ' +
    'После изменения страницы коротко скажи, что сделано; пользователь увидит её на экране.'
  )
}

export type ToolResult = { tool_use_id: string; name: string; content: string; is_error?: boolean }

/** Исполнить вызов клиентского инструмента на сервере модуля. */
export async function runHtmlTool(name: string, input: Record<string, unknown>): Promise<ToolResult> {
  const navId = activeHtmlNavId()
  const toolUseId = String((input as { _toolUseId?: string })._toolUseId ?? '')
  const clean: Record<string, unknown> = { ...input }
  delete clean._toolUseId
  if (navId === null || !['html_page_get', 'html_page_set', 'html_page_append'].includes(name)) {
    return {
      tool_use_id: toolUseId,
      name,
      content: JSON.stringify({ error: 'Нет открытой HTML-страницы или неизвестный инструмент' }),
      is_error: true,
    }
  }
  try {
    const res = await fetch('/htmlpage/tools/call', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ name, input: clean, nav_id: navId }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      return {
        tool_use_id: toolUseId,
        name,
        content: JSON.stringify({ error: (data as { detail?: string }).detail ?? `HTTP ${res.status}` }),
        is_error: true,
      }
    }
    return { tool_use_id: toolUseId, name, content: JSON.stringify((data as { result?: unknown }).result ?? {}) }
  } catch (err) {
    return {
      tool_use_id: toolUseId,
      name,
      content: JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      is_error: true,
    }
  }
}
