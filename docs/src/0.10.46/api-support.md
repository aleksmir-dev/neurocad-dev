# API техподдержки

!lead help.neurocad-dev.ru — не только сайт-справочник, но и HTTP API: его можно подключить как техподдержку к своему проекту на neurocad-dev (в том числе к neurocad-dev.ru). Тот же консультант по базе знаний ответит и в браузере, и по API.

## Эндпоинты

| Метод | Путь | Что делает |
| --- | --- | --- |
| `POST` | `/api/help/ask` | задать вопрос по neurocad-dev: `{question, history?}` → `{answer, sources[], usage}` |
| `POST` | `/api/help/v1/chat/completions` | OpenAI-совместимый чат: `{messages:[{role,content}], model?, stream?}` → `choices[0].message.content` |
| `GET` | `/api/help/search?q=&limit=` | поиск по базе знаний (чанки с оценкой) |
| `GET` | `/api/help/articles` | список статей справочника |
| `GET` | `/api/help/articles/{slug}` | статья целиком: `{title, html, text, url}` |
| `GET` | `/api/help/state` | состояние: настроен ли LLM, размер базы знаний, лимит |
| `GET` | `/api/help/health` | простой health-check для мониторинга |

## Как спросить

```bash
curl -s -X POST https://help.neurocad-dev.ru/api/help/ask \
  -H 'Content-Type: application/json' \
  -d '{"question":"Как подключить свой модуль?"}'
```

Ответ:

```json
{
  "question": "Как подключить свой модуль?",
  "answer": "Модуль — это папка app/core/<имя> с module.py, где объявлен router ...",
  "sources": [{"title": "…", "source": "neurocad-dev-docs", "key": "…", "score": 0.9}],
  "usage": {"input_tokens": 0, "output_tokens": 0}
}
```

## OpenAI-совместимый вызов

Для чат-клиентов и библиотек, которые умеют работать с OpenAI API, есть `POST /api/help/v1/chat/completions` — тот же консультант, но в формате `chat/completions`:

```bash
curl -s -X POST https://help.neurocad-dev.ru/api/help/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer <API-ключ>' \
  -d '{"messages":[{"role":"user","content":"Как настроить вход через Яндекс?"}]}'
```

- адрес и путь: `https://help.neurocad-dev.ru/api/help/v1`;
- ключ: `Authorization: Bearer …` — задаётся в админке (настройки модуля «Помощник», ключ `api_key`); если ключ не задан — эндпоинт открыт с лимитом по IP;
- в ответе — обычная структура `{id, object, choices, usage}`; в `choices[0].message.content` — ответ со ссылками на источники.

## Из кода проекта на neurocad-dev

```python
import httpx

async def ask_help(question: str) -> str:
    async with httpx.AsyncClient(timeout=60) as client:
        r = await client.post(
            "https://help.neurocad-dev.ru/api/help/ask",
            json={"question": question},
        )
        r.raise_for_status()
        return r.json()["answer"]
```

Можно переиспользовать как инструмент (tool) вашего ассистента или кнопку «Спросить у техподдержки» в своём проекте.

## Лимиты и бесплатность

- вопросы бесплатны, в том числе гостям;
- 12 вопросов в минуту с одного IP (скользящее окно);
- длина вопроса — до 2000 символов;
- ответ опирается на базу знаний: документацию библиотеки (README/CHANGELOG/RELEASE_NOTES), статьи справочника и код встроенных модулей.

## Лимит и ключ API

Настройки модуля `help`: `api_key` (секрет, Bearer для `v1/chat/completions`). Лимит по IP действует всегда. Ответы с ошибкой — `{"detail": "…"}` с `400/429/502/503`.

## Дальше

- [Встроенный чат и база знаний]({{base:chat}})
- [Частые вопросы]({{base:faq}})
