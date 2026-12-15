import { useEffect } from 'react'
import './RoleplayPage.css'

type Props = {
  onStart: () => void
  onPricing: () => void
}

/**
 * Ролевые игры с ИИ.
 *
 * Главная задача страницы — объяснить незнакомое слово. Человек,
 * который впервые слышит «ролить», должен за первые экраны понять,
 * что это такое, как начать и чего не будет. Только потом — цена.
 *
 * Светлое оформление и праздничное настроение: в поиске ролевые ищут
 * по словам «ролка», «ролевая игра с нейросетью», «промт для персонажа»,
 * а не по сленгу из соцсетей.
 */
export default function RoleplayPage({ onStart, onPricing }: Props) {
  useEffect(() => {
    try {
      sessionStorage.setItem('chatSource', 'roleplay')
    } catch {
      // приватный режим — не критично
    }
    document.title = 'Ролевые игры с ИИ — что такое ролить и как начать'
    const desc =
      'Ролевая игра с нейросетью: пишете карточку персонажа и история ' +
      'идёт дальше сама. Объясняем, что такое «ролить», как начать ' +
      'и почему в Ассистенте длинные сюжеты не обрываются.'
    let meta = document.querySelector('meta[name="description"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'description')
      document.head.appendChild(meta)
    }
    meta.setAttribute('content', desc)
  }, [])

  return (
    <div className="rp">
      <header className="rp-head">
        <a
          href="/"
          className="rp-logo"
          onClick={e => { e.preventDefault(); onStart() }}
        >
          Ассистент
        </a>
        <button className="rp-head-cta" onClick={onStart}>
          Открыть чат
        </button>
      </header>

      <main className="rp-main">
        {/* Первый экран: сразу объясняем слово */}
        <section className="rp-hero">
          <div className="rp-hero-text">
            <p className="rp-kicker">Ролевые игры с ИИ</p>
            <h1 className="rp-h1">Что такое «ролить»</h1>
            <p className="rp-lead">
              Ролить — значит играть роль в переписке с нейросетью.
              Вы даёте ей карточку персонажа, а дальше вместе пишете
              историю: она отвечает за героя, вы — за своего.
              Как книга, но вторую половину придумывает ИИ.
            </p>
            <div className="rp-hero-actions">
              <button className="rp-btn rp-btn-main" onClick={onStart}>
                Попробовать бесплатно
              </button>
              <span className="rp-hero-note">
                5 сообщений без регистрации
              </span>
            </div>
          </div>

          {/* Иллюстрация: диалог из ролевой */}
          <div className="rp-hero-art" aria-hidden="true">
            <svg viewBox="0 0 320 260" role="presentation">
              <defs>
                <linearGradient id="rpSky" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#eef3ff" />
                  <stop offset="1" stopColor="#fff7ee" />
                </linearGradient>
                <linearGradient id="rpCard" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#4a6cff" />
                  <stop offset="1" stopColor="#7b5cff" />
                </linearGradient>
              </defs>

              <rect width="320" height="260" rx="22" fill="url(#rpSky)" />

              {/* декоративные точки */}
              <circle cx="46" cy="40" r="4" fill="#ffb84d" />
              <circle cx="278" cy="52" r="6" fill="#8fb0ff" opacity="0.6" />
              <circle cx="262" cy="212" r="4" fill="#ff8fab" opacity="0.7" />
              <circle cx="36" cy="196" r="3" fill="#79d0a5" />

              {/* карточка персонажа */}
              <g transform="translate(26 62)">
                <rect width="150" height="86" rx="14" fill="url(#rpCard)" />
                <circle cx="30" cy="32" r="14" fill="#ffffff" opacity="0.92" />
                <circle cx="30" cy="28" r="6" fill="#4a6cff" />
                <path
                  d="M18 44c3-7 21-7 24 0"
                  fill="#4a6cff"
                  opacity="0.85"
                />
                <rect x="52" y="24" width="82" height="7" rx="3.5" fill="#fff" opacity="0.9" />
                <rect x="52" y="38" width="58" height="6" rx="3" fill="#fff" opacity="0.62" />
                <rect x="20" y="62" width="110" height="6" rx="3" fill="#fff" opacity="0.45" />
              </g>

              {/* реплика ИИ */}
              <g transform="translate(96 158)">
                <rect width="198" height="60" rx="16" fill="#ffffff" />
                <rect x="18" y="18" width="128" height="7" rx="3.5" fill="#c9d4ea" />
                <rect x="18" y="32" width="96" height="7" rx="3.5" fill="#dde5f2" />
                <circle cx="166" cy="42" r="8" fill="#8fb0ff" />
              </g>

              {/* реплика человека */}
              <g transform="translate(190 30)">
                <rect width="104" height="34" rx="12" fill="#f0f4ff" />
                <rect x="14" y="13" width="76" height="7" rx="3.5" fill="#b9c8e8" />
              </g>
            </svg>
          </div>
        </section>

        {/* Как это выглядит */}
        <section className="rp-block">
          <h2>Как это выглядит на практике</h2>
          <div className="rp-example">
            <div className="rp-msg rp-msg-user">
              <span className="rp-msg-who">Вы</span>
              <p>
                Ты — Маркус, 27 лет, частный детектив в дождливом городе.
                Говоришь короткими фразами, много куришь, не доверяешь
                людям. Не пиши за моего персонажа.
              </p>
            </div>
            <div className="rp-msg rp-msg-ai">
              <span className="rp-msg-who">Ассистент</span>
              <p>
                Маркус щурится сквозь сигаретный дым, отодвигает бумаги
                и кивает на стул напротив.
                <br />
                — Присаживайтесь. И сразу к делу: мне не нравятся люди,
                которые торопятся.
              </p>
            </div>
          </div>
          <p className="rp-block-note">
            Карточка героя уходит первым сообщением. Дальше — обычная
            переписка, и сюжет собирается сам.
          </p>
        </section>

        {/* Три шага */}
        <section className="rp-block">
          <h2>С чего начать</h2>
          <ol className="rp-steps">
            <li>
              <b>Опишите героя.</b> Имя, возраст, характер, как говорит.
              Чем точнее — тем живее ответы.
            </li>
            <li>
              <b>Опишите сцену.</b> Где вы находитесь и что только что
              случилось.
            </li>
            <li>
              <b>Задайте правила.</b> «Не пиши за моего персонажа»,
              «не выходи из роли», «2–4 абзаца».
            </li>
          </ol>
        </section>

        {/* Сравнение */}
        <section className="rp-compare">
          <div className="rp-col rp-col-bad">
            <h3>Бесплатный чат</h3>
            <ul>
              <li>Квота заканчивается посреди сцены</li>
              <li>Длинный пост режется на куски</li>
              <li>Персонаж забывает сюжет к 20-му ходу</li>
            </ul>
          </div>
          <div className="rp-col rp-col-good">
            <h3>Ассистент — 500 ₽</h3>
            <ul>
              <li><b>400 млн токенов</b> на месяц</li>
              <li>Правила в карточке не теряются</li>
              <li>Все чаты открываются всегда</li>
            </ul>
          </div>
        </section>

        {/* Цена и кнопка */}
        <div className="rp-price">
          <div className="rp-price-num">500 ₽</div>
          <div className="rp-price-note">
            за 30 дней · 400 млн токенов
            <br />
            голос, файлы и поиск — включены
          </div>
        </div>

        <div className="rp-cta">
          <button className="rp-btn rp-btn-main" onClick={onStart}>
            <span style={{ display: 'block' }}>Попробовать бесплатно</span>
            <span className="rp-btn-sub">3 дня Pro в подарок</span>
          </button>
          <button className="rp-btn rp-btn-ghost" onClick={onPricing}>
            Что входит
          </button>
        </div>
        <p className="rp-free">
          5 сообщений в день без регистрации. Регистрация бесплатна и даёт
          3 дня Pro в подарок — карта не нужна.
        </p>

        {/* Границы */}
        <section className="rp-block">
          <h2>Что модели не нравится</h2>
          <p>
            Ролевые — только для персонажей от 18 лет. Сцен с
            несовершеннолетними и откровенного 18+ Ассистент не пишет:
            это правило, а не настройка. Зато характер, конфликт, диалоги
            и сюжет — сколько нужно.
          </p>
        </section>

        <section className="rp-block">
          <h2>Чем это не является</h2>
          <p>
            Ассистент — не официальный DeepSeek и не связан с ним. Мы
            подключаемся к их API и убираем дневные квоты и обрезку
            длинных сообщений.
          </p>
        </section>

        <div className="rp-cta rp-cta-bottom">
          <button className="rp-btn rp-btn-main" onClick={onStart}>
            Открыть чат
          </button>
        </div>
      </main>
    </div>
  )
}
