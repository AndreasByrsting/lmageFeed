import type { ThemeMode } from '../theme'
import { Auto, Gear, Moon, Sun } from '../icons'

interface Props {
  mode: ThemeMode
  onTheme: () => void
  onAdmin: () => void
  count: number
  loading?: boolean
}

const title: Record<ThemeMode, string> = {
  auto: '跟随时间（6:00–18:00 日间）',
  light: '日间配色',
  dark: '夜间配色',
}

export function TopBar({ mode, onTheme, onAdmin, count }: Props) {
  const Icon = mode === 'auto' ? Auto : mode === 'light' ? Sun : Moon
  return (
    <header className="topbar">
      <div className="brand">
        <h1>Image Feed</h1>
        <span className="dot" />
        <span className="sub">{count ? `${count} 张` : '影像流'}</span>
      </div>
      <div className="topbar-actions">
        <button className="icon-btn" onClick={onTheme} title={title[mode]} aria-label={title[mode]}>
          <Icon size={18} />
          {mode === 'auto' && <span className="badge">自动</span>}
        </button>
        <button className="icon-btn" onClick={onAdmin} title="管理后台" aria-label="管理后台">
          <Gear size={17} />
        </button>
      </div>
    </header>
  )
}
