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

/** id карточки «Шаблон HTML», открытой на экране (ставит HtmlTemplateScreen). */
export function activeHtmlTemplateNavId(): number | null {
  const raw = (globalThis as { __neurocadHtmlTemplateNavId__?: number | null }).__neurocadHtmlTemplateNavId__
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** id открытого каталога страниц (ставит CatalogScreen; 0/null — нет). */
export function activeCatalogNavId(): number | null {
  const raw = (globalThis as { __neurocadCatalogNavId__?: number | null }).__neurocadCatalogNavId__
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Инструменты агента «Каталог страниц» (когда открыт экран каталога). */
export function catalogTools(): ClientToolDef[] {
  if (activeCatalogNavId() === null) return []
  return [
    {
      name: 'catalog_get_tree',
      description: 'Прочитать дерево каталога страниц (JSON {"items": [{title, nav_id, children}]}).',
      input_schema: { type: 'object', properties: {} },
    },
    {
      name: 'catalog_set_tree',
      description:
        'Заменить дерево каталога целиком. items — ветки {title, nav_id?, children?}; nav_id — карточка модуля htmlpage.',
      input_schema: {
        type: 'object',
        properties: { items: { type: 'array', description: 'Ветки дерева', items: { type: 'object' } } },
        required: ['items'],
      },
    },
    {
      name: 'catalog_from_folder',
      description:
        'Построить каталог из папки навигатора: для каждой карточки папки создать карточку htmlpage и включить в дерево (вложенные папки — вложенные ветки). Если folder_id не задан — из папки, где лежит каталог.',
      input_schema: {
        type: 'object',
        properties: { folder_id: { type: 'integer', description: 'ID папки навигатора' } },
      },
    },
    {
      name: 'catalog_add_page',
      description: 'Создать новую карточку «HTML-страница» и добавить её в дерево каталога.',
      input_schema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Название страницы' },
          parent_nav_id: { type: 'integer', description: 'Ветка-родитель в дереве (nav_id)' },
        },
        required: ['title'],
      },
    },
    {
      name: 'catalog_link_page',
      description: 'Добавить в дерево каталога существующую карточку «HTML-страница» (по её nav_id).',
      input_schema: {
        type: 'object',
        properties: {
          page_nav_id: { type: 'integer', description: 'nav_id карточки htmlpage' },
          title: { type: 'string', description: 'Подпись в дереве' },
          parent_nav_id: { type: 'integer', description: 'Ветка-родитель в дереве' },
        },
        required: ['page_nav_id'],
      },
    },
    {
      name: 'catalog_move',
      description: 'Перенести ветку дерева (по nav_id) в родитель parent_nav_id (пусто — в корень).',
      input_schema: {
        type: 'object',
        properties: { nav_id: { type: 'integer' }, parent_nav_id: { type: 'integer' } },
        required: ['nav_id'],
      },
    },
    {
      name: 'catalog_set_default',
      description: 'Задать страницу каталога по умолчанию (которая откроется при входе в каталог).',
      input_schema: {
        type: 'object',
        properties: { page_nav_id: { type: 'integer', description: 'nav_id страницы из дерева' } },
        required: ['page_nav_id'],
      },
    },
    {
      name: 'catalog_remove',
      description: 'Убрать ветку из дерева каталога (карточка htmlpage остаётся в навигаторе).',
      input_schema: { type: 'object', properties: { nav_id: { type: 'integer' } }, required: ['nav_id'] },
    },
  ]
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

/** Инструменты агента «Шаблон HTML» (когда открыт экран шаблона). */
export function htmlTemplateTools(): ClientToolDef[] {
  if (activeHtmlTemplateNavId() === null) return []
  return [
    {
      name: 'html_template_get',
      description:
        'Прочитать шаблон HTML карточки модуля «Шаблон HTML». Возвращает title, html (каркас со слотом content) и css.',
      input_schema: {
        type: 'object',
        properties: {
          template_id: { type: 'string', description: "id шаблона, по умолчанию 'index'" },
        },
      },
    },
    {
      name: 'html_template_set',
      description:
        'Создать или заменить шаблон HTML карточки: html — полный каркас страницы (со слотом <main data-slot="content"></main>), css — стили каркаса.',
      input_schema: {
        type: 'object',
        properties: {
          template_id: { type: 'string', description: "id шаблона, по умолчанию 'index'" },
          title: { type: 'string', description: 'Название шаблона' },
          html: { type: 'string', description: 'HTML-каркас со слотом content' },
          css: { type: 'string', description: 'CSS шаблона' },
        },
        required: ['html'],
      },
    },
  ]
}

/** Системная подсказка про инструменты, когда открыт «Шаблон HTML». */
export function htmlTemplatePrompt(): string {
  if (activeHtmlTemplateNavId() === null) return ''
  return (
    '\n\nСейчас пользователь открыл карточку модуля «Шаблон HTML». ' +
    'Чтобы создать или изменить шаблон, вызывай инструменты html_template_set / html_template_get. ' +
    'Шаблон — полный HTML-каркас страницы со слотом <main data-slot="content"></main> и CSS; ' +
    'содержимое pages подставляется в слот. После изменения коротко скажи, что сделано.'
  )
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

/** Системная подсказка агента каталога (когда открыт экран каталога). */
export function catalogPrompt(): string {
  if (activeCatalogNavId() === null) return ''
  return (
    '\n\nСейчас пользователь открыл карточку модуля «Каталог страниц». ' +
    'Дерево каталога правишь инструментами catalog_* (catalog_get_tree, catalog_set_tree, catalog_from_folder, ' +
    'catalog_add_page, catalog_link_page, catalog_move, catalog_remove). ' +
    'Страницы каталога — карточки «HTML-страница» (ссылки по nav_id); их контент создаёшь и правишь html_page_set/append ' +
    '(сейчас открыта страница — html_page_* работают по ней; для другой страницы сначала открой её). ' +
    'Не проси пользователя править дерево руками — делай сам и коротко отчитывайся.'
  )
}

export type ToolResult = { tool_use_id: string; name: string; content: string; is_error?: boolean }

/** Исполнить вызов клиентского инструмента на сервере модуля. */
const CATALOG_TOOLS = [
  'catalog_get_tree', 'catalog_set_tree', 'catalog_from_folder', 'catalog_add_page',
  'catalog_link_page', 'catalog_move', 'catalog_remove', 'catalog_set_default',
]

export async function runHtmlTool(name: string, input: Record<string, unknown>): Promise<ToolResult> {
  const toolUseId = String((input as { _toolUseId?: string })._toolUseId ?? '')
  const clean: Record<string, unknown> = { ...input }
  delete clean._toolUseId

  if (CATALOG_TOOLS.includes(name)) {
    const catId = activeCatalogNavId()
    if (catId === null) {
      return { tool_use_id: toolUseId, name, content: JSON.stringify({ error: 'Каталог не открыт' }), is_error: true }
    }
    try {
      const res = await fetch('/catalog/tools/call', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ name, input: clean, nav_id: catId }),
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
      try {
        window.dispatchEvent(new CustomEvent('neurocad:catalog-changed'))
      } catch {
        /* ignore */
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

  if (['html_template_get', 'html_template_set'].includes(name)) {
    const tplId = activeHtmlTemplateNavId()
    if (tplId === null) {
      return { tool_use_id: toolUseId, name, content: JSON.stringify({ error: 'Шаблон не открыт' }), is_error: true }
    }
    try {
      const res = await fetch('/htmltemplate/tools/call', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ name, input: clean, nav_id: tplId }),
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
      try {
        window.dispatchEvent(new CustomEvent('neurocad:htmltemplate-changed'))
      } catch {
        /* ignore */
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

  const navId = activeHtmlNavId()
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
