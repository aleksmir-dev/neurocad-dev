// src/components/admin/ui/SafeBlock.tsx
//
// Граница ошибок для отдельного блока экрана.
// Раньше любая ошибка рендера (например .toFixed() на undefined)
// роняла ВСЮ страницу — интерфейс «исчезал», оставался белый экран.
// Теперь падает только этот блок, остальное продолжает работать.

import { Component, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  title?: string
}

interface State {
  error: Error | null
}

export class SafeBlock extends Component<Props, State> {
  override state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  override componentDidCatch(error: Error) {
    // в консоль браузера — для разбора
    console.error('[SafeBlock]', error)
  }

  override render() {
    if (this.state.error) {
      return (
        <div
          className="aai-panel"
          style={{
            padding: '16px 18px',
            border: '1px solid var(--aai-red, #d33)',
            borderRadius: 12,
            fontSize: 13,
            lineHeight: 1.55,
          }}
        >
          <b>{this.props.title || 'Этот блок не смог отобразиться'}</b>
          <div style={{ color: 'var(--aai-text-3)', marginTop: 4 }}>
            {this.state.error.message}
          </div>
          <button
            className="aai-btn aai-btn-ghost aai-btn-sm"
            style={{ marginTop: 10 }}
            onClick={() => this.setState({ error: null })}
          >
            Попробовать снова
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
