// src/components/legal/LegalPage.tsx

import { useEffect } from 'react'

interface LegalPageProps {
  title: string
  content: string
  onBack: () => void
}

export function LegalPage({ title, content, onBack }: LegalPageProps) {
  // Прокручиваем страницу наверх при открытии
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  return (
    <div style={{ minHeight: '100vh', background: '#f9f9f9', padding: '40px 20px', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ maxWidth: '800px', margin: '0 auto', background: '#ffffff', padding: '40px', borderRadius: '16px', boxShadow: '0 4px 24px rgba(0,0,0,0.06)' }}>
        
        <button 
          onClick={onBack}
          style={{ background: 'none', border: 'none', color: '#4a6ee0', cursor: 'pointer', marginBottom: '24px', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px', padding: 0 }}
        >
          ← Вернуться назад
        </button>

        <h1 style={{ fontSize: '28px', fontWeight: 700, color: '#1a1a1a', marginBottom: '24px', borderBottom: '1px solid #e5e5e5', paddingBottom: '16px' }}>
          {title}
        </h1>

        <div style={{ 
          fontSize: '15px', 
          lineHeight: 1.6, 
          color: '#333',
          whiteSpace: 'pre-wrap'
        }}>
          {content}
        </div>

      </div>
    </div>
  )
}