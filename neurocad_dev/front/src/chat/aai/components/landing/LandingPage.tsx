// src/components/landing/LandingPage.tsx — публичный лендинг с оффером

import { useEffect, useState } from 'react'
import './LandingPage.css'
import { api } from '../admin/api.js'
import { useSeo } from '../blog/useSeo.js'
import {
  IconFlame, IconVoice, IconImage, IconLightning, IconShield, IconWallet,
  IconCheck, IconX as IconClose, IconSpark,
} from '../admin/ui/icons.js'

type PostPreview = { id: number; slug: string; title: string; description: string; cover_emoji: string; published_at: string | null; svg: string; svg_card: string }

type Props = { onNavigate: (path: string) => void }

const FEATURES = [
  { Icon: IconSpark, title: 'Без суточных лимитов', text: 'DeepSeek режет на 5 сообщениях в день? У нас подписка даёт 400 млн токенов в месяц — хватает на сотни диалогов.', color: 'var(--aai-accent)', bg: 'var(--aai-accent-soft)' },
  { Icon: IconVoice, title: 'Голосовой ввод', text: 'Говорите вслух — ассистент надиктует и ответит. Удобно на ходу и на телефоне.', color: 'var(--aai-purple)', bg: 'var(--aai-purple-soft)' },
  { Icon: IconImage, title: 'Картинки и файлы', text: 'Отправьте фото, PDF или таблицу — разберём и ответим по делу.', color: 'var(--aai-green)', bg: 'var(--aai-green-soft)' },
  { Icon: IconLightning, title: 'Быстрые ответы', text: 'Тот же DeepSeek, но без очередей и ограничений выходного дня.', color: 'var(--aai-amber)', bg: 'var(--aai-amber-soft)' },
  { Icon: IconShield, title: 'Приватность', text: 'Диалоги хранятся у вас, персональные данные не передаются третьим лицам.', color: 'var(--aai-accent)', bg: 'var(--aai-accent-soft)' },
  { Icon: IconWallet, title: '3 дня Pro в подарок', text: 'Зарегистрируйтесь — и 3 дня Pro бесплатно: голос, картинки, поиск. После подарка 500 ₽ в месяц за 400 млн токенов.', color: 'var(--aai-green)', bg: 'var(--aai-green-soft)' },
]

const FAQ = [
  {
    q: 'Почему у DeepSeek появились лимиты?',
    a: 'В ноябре 2026 DeepSeek ввёл ограничения: примерно 40 тыс. знаков на запрос, закрытие диалогов через 7 дней и суточную квоту. Причина — дефицит вычислительных мощностей, который сохранится до 2027–2028 года. Мы работаем через собственные аккаунты и берём такие ограничения на себя.',
  },
  {
    q: 'Чем это отличается от обычного DeepSeek?',
    a: 'Тот же самый DeepSeek — но без необходимости думать о лимитах, входа по VPN и просроченных квот. Плюс голосовой ввод, загрузка файлов и единое место для всех диалогов.',
  },
  {
    q: 'Сколько стоит и как оплатить?',
    a: '500 ₽ в месяц — до 400 млн токенов. Без суточных ограничений: расходуйте, когда удобно. Оплата картой или по СБП.',
  },
  {
    q: 'Что в бесплатном тарифе?',
    a: 'Без регистрации — 5 сообщений в день. Зарегистрируйтесь и подтвердите почту — '
      + 'получите 3 дня Pro в подарок: голос, картинки, поиск и 40 млн токенов. '
      + 'После подарка остаётся 5 сообщений в день.',
  },
  {
    q: 'Что за подарок при регистрации?',
    a: 'Неделя полного Pro бесплатно — после подтверждения почты. '
      + 'Голосовой ввод, картинки, поиск в интернете и 40 млн токенов. '
      + 'Карта не нужна, продлевать не обязательно.',
  },
]

export function LandingPage({ onNavigate }: Props) {
  const [posts, setPosts] = useState<PostPreview[]>([])
  const [openFaq, setOpenFaq] = useState<number | null>(0)

  useSeo({
    title: 'Ассистент — DeepSeek без суточных квот за 500 ₽ в месяц',
    description: 'DeepSeek без суточных лимитов: голосовой ввод, картинки и файлы. 5 сообщений бесплатно каждый день, подписка PRO с лимитом 400 млн токенов в месяц — 500 ₽.',
    path: '/',
    image: '/api/blog/og/home.svg',
  })

  useEffect(() => {
    api.get<PostPreview[]>('/api/blog/posts').then(p => setPosts(p.slice(0, 3))).catch(() => {})
  }, [])

  return (
    <div className="lp-page">
      {/* Шапка */}
      <header className="lp-header">
        <div className="lp-container lp-header-inner">
          <button className="lp-logo" onClick={() => onNavigate('/')}>
            <span className="lp-logo-mark">A</span>
            <span><b>Ассистент</b></span>
          </button>
          <nav className="lp-nav">
            <button onClick={() => document.getElementById('features')?.scrollIntoView({ behavior: 'smooth' })}>Возможности</button>
            <button onClick={() => document.getElementById('pricing')?.scrollIntoView({ behavior: 'smooth' })}>Тарифы</button>
            <button onClick={() => onNavigate('/blog')}>Блог</button>

          </nav>
          <div className="lp-header-actions">
            <button className="lp-btn lp-btn-ghost" onClick={() => onNavigate('/login')}>Войти</button>
            <button className="lp-btn lp-btn-primary" onClick={() => onNavigate('/login')}>Начать бесплатно</button>
          </div>
        </div>
      </header>

      {/* Герой */}
      <section className="lp-hero">
        <div className="lp-container lp-hero-inner">
          <div className="lp-hero-text">
            <span className="lp-pill"><IconFlame size={14} /> DeepSeek ввёл лимиты 16–17 ноября 2026</span>
            <h1>
              DeepSeek <span className="lp-grad">без суточных квот</span>.<br />
              Хватит на месяцы, а не на 5 сообщений в день.
            </h1>
            <p className="lp-lead">
              Тот же DeepSeek — с голосовым вводом, картинками и подпиской на 400 млн токенов в месяц.
              500 ₽ в месяц. Без VPN, без ожидания и без «доступное количество знаков
              исчерпано».
            </p>
            <div className="lp-hero-cta">
              <button className="lp-btn lp-btn-primary lp-btn-lg" onClick={() => onNavigate('/login')}>
                Попробовать бесплатно
              </button>
              <button className="lp-btn lp-btn-outline lp-btn-lg" onClick={() => document.getElementById('pricing')?.scrollIntoView({ behavior: 'smooth' })}>
                Узнать про тарифы
              </button>
            </div>
            <div className="lp-trust">
              <span>5 бесплатных сообщений каждый день</span>
              <span>Оплата картой из России</span>
              <span>Без установки</span>
            </div>
          </div>

          <div className="lp-hero-art" aria-hidden>
            <div className="lp-chat-mock">
              <div className="lp-chat-head">
                <span className="lp-dot" /><span className="lp-dot" /><span className="lp-dot" />
                <span className="lp-chat-title">Новый чат</span>
              </div>
              <div className="lp-chat-body">
                <div className="lp-bubble lp-bubble-user">Помоги составить план продвижения на 3 000 ₽</div>
                <div className="lp-bubble lp-bubble-ai">
                  Конечно. Разложу по шагам: сначала узкие запросы в Яндексе,
                  затем ретаргетинг ВК и две экспертные статьи…
                  <span className="lp-typing"><i /><i /><i /></span>
                </div>
                <div className="lp-bubble lp-bubble-user lp-small">А голосом можно?</div>
                <div className="lp-bubble lp-bubble-ai lp-small lp-inline"><IconVoice size={13} /> Да, нажмите микрофон — надиктую.</div>
              </div>
              <div className="lp-chat-input">
                <span>Сообщение…</span>
                <span className="lp-mic"><IconVoice size={16} /></span>
              </div>
            </div>
            <div className="lp-float lp-float-1"><IconSpark size={14} /> 400 млн токенов</div>
            <div className="lp-float lp-float-2"><IconLightning size={14} /> Ответ за секунды</div>
          </div>
        </div>
      </section>

      {/* Проблема → решение */}
      <section className="lp-problem">
        <div className="lp-container">
          <div className="lp-compare">
            <div className="lp-compare-col lp-compare-bad">
              <h3>Сам DeepSeek</h3>
              <ul className="lp-compare-list lp-compare-neg">
                <li><IconClose size={15} /> ~40 тыс. знаков на запрос</li>
                <li><IconClose size={15} /> Диалоги закрываются через 7 дней</li>
                <li><IconClose size={15} /> Суточная квота исчерпывается к вечеру</li>
                <li><IconClose size={15} /> Нужен VPN и зарубежная карта</li>
              </ul>
            </div>
            <div className="lp-compare-col lp-compare-good">
              <h3>Ассистент</h3>
              <ul className="lp-compare-list lp-compare-pos">
                <li><IconCheck size={15} /> 400 млн токенов в месяц — без суточных квот</li>
                <li><IconCheck size={15} /> История диалогов всегда с вами</li>
                <li><IconCheck size={15} /> Голос, картинки, файлы</li>
                <li><IconCheck size={15} /> Оплата картой из России, 500 ₽</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Возможности */}
      <section id="features" className="lp-section">
        <div className="lp-container">
          <h2 className="lp-section-title">Всё, что нужно от AI — в одном окне</h2>
          <p className="lp-section-sub">DeepSeek, который перестал упираться в лимиты</p>
          <div className="lp-features">
            {FEATURES.map(f => (
              <div key={f.title} className="lp-feature">
                <span className="lp-feature-icon" style={{ background: f.bg, color: f.color }}><f.Icon size={20} /></span>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Тарифы */}
      <section id="pricing" className="lp-section lp-pricing">
        <div className="lp-container">
          <h2 className="lp-section-title">Простой и честный тариф</h2>
          <p className="lp-section-sub">Никаких скрытых платежей и платных «токенов»</p>
          <div className="lp-plans">
            <div className="lp-plan">
              <div className="lp-plan-name">Бесплатно</div>
              <div className="lp-plan-price">0 ₽<span>/навсегда</span></div>
              <ul>
                <li>5 сообщений в день</li>
                <li>Все базовые функции</li>
                <li>История диалогов</li>
              </ul>
              <button className="lp-btn lp-btn-outline lp-btn-block" onClick={() => onNavigate('/login')}>Начать бесплатно</button>
            </div>
            <div className="lp-plan lp-plan-featured">
              <div className="lp-plan-badge">Выбор большинства</div>
              <div className="lp-plan-name">Pro</div>
              <div className="lp-plan-price">500 ₽<span>/месяц</span></div>
              <ul>
                <li><b>400 млн токенов в месяц</b> — без суточных ограничений</li>
                <li><b>Все функции входят в лимит:</b> голос, картинки, поиск, транскрибация</li>
                <li>Приоритетные ответы</li>
                <li>Поддержка</li>
              </ul>
              <button className="lp-btn lp-btn-primary lp-btn-block" onClick={() => onNavigate('/login')}>Оформить Pro</button>
            </div>
          </div>
        </div>
      </section>

      {/* Блог */}
      {posts.length > 0 ? (
        <section className="lp-section">
          <div className="lp-container">
            <h2 className="lp-section-title">Пишем об AI — по делу</h2>
            <p className="lp-section-sub">Разбираемся в лимитах, тарифах и инструментах вместе</p>
            <div className="lp-posts">
              {posts.map(p => (
                <button key={p.id} className="lp-post" onClick={() => onNavigate(`/blog/${p.slug}`)}>
                  <span className="lp-post-art">
                    <img src={p.svg_card} alt="" loading="lazy" width={720} height={400} />
                  </span>
                  <h3>{p.title}</h3>
                  <p>{p.description}</p>
                </button>
              ))}
            </div>
            <div className="lp-center">
              <button className="lp-btn lp-btn-ghost" onClick={() => onNavigate('/blog')}>Все статьи →</button>
            </div>
          </div>
        </section>
      ) : null}

      {/* FAQ */}
      <section className="lp-section lp-faq">
        <div className="lp-container lp-faq-inner">
          <h2 className="lp-section-title">Частые вопросы</h2>
          <div className="lp-faq-list">
            {FAQ.map((f, i) => (
              <div key={f.q} className={`lp-faq-item ${openFaq === i ? 'open' : ''}`}>
                <button onClick={() => setOpenFaq(openFaq === i ? null : i)}>
                  <span>{f.q}</span>
                  <span className="lp-faq-toggle">{openFaq === i ? '−' : '+'}</span>
                </button>
                {openFaq === i ? <p>{f.a}</p> : null}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Финальный CTA */}
      <section className="lp-cta">
        <div className="lp-container lp-cta-inner">
          <h2>Начните чат с DeepSeek без суточных квот</h2>
          <p>5 сообщений бесплатно уже сегодня — без карты и установки.</p>
          <button className="lp-btn lp-btn-primary lp-btn-lg" onClick={() => onNavigate('/login')}>Попробовать бесплатно</button>
        </div>
      </section>

      <footer className="lp-footer">
        <div className="lp-container lp-footer-inner">
          <div>
            <div className="lp-logo">
              <span className="lp-logo-mark">A</span>
              <span><b>Ассистент</b></span>
            </div>
            <p className="lp-footer-copy">© 2026 Ассистент. Работает на модели DeepSeek.</p>
          </div>
          <div className="lp-footer-links">
            {/* Ссылки на посадочные: без них Яндекс не узнаёт о страницах
                и они не получают поисковый трафик. */}
            <button onClick={() => onNavigate('/deepseek')}>
              DeepSeek без лимитов
            </button>
            <button onClick={() => onNavigate('/analog-chatgpt')}>
              Аналог ChatGPT
            </button>
            <button onClick={() => onNavigate('/tokens')}>
              Токены DeepSeek
            </button>
            <button onClick={() => onNavigate('/not-deepseek')}>
              Осторожно: подделки DeepSeek
            </button>
            <button onClick={() => onNavigate('/policy')}>Политика конфиденциальности</button>
            <button onClick={() => onNavigate('/rules')}>Правила использования</button>
            <button onClick={() => onNavigate('/requisites')}>Реквизиты и оплата</button>
            <button onClick={() => onNavigate('/blog')}>Блог</button>

            <a
              href="https://max.ru/join/iM3e-0BfoBRfHKf1az-yWh4ghqS4zDE6qLGH1StIjRA"
              target="_blank"
              rel="noopener noreferrer"
            >
              Группа в MAX
            </a>
          </div>
        </div>
      </footer>
    </div>
  )
}
