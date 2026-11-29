import { useCallback, useEffect, useState } from 'react'

export type ThemeMode = 'auto' | 'light' | 'dark'
export type EffectiveTheme = 'light' | 'dark'

const KEY = 'imagefeed.theme'

function autoTheme(d = new Date()): EffectiveTheme {
  const h = d.getHours()
  return h >= 6 && h < 18 ? 'light' : 'dark'
}

export function readStoredMode(): ThemeMode {
  const v = localStorage.getItem(KEY)
  return v === 'light' || v === 'dark' || v === 'auto' ? v : 'auto'
}

export function useTheme() {
  const [mode, setMode] = useState<ThemeMode>(readStoredMode)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 30_000)
    return () => window.clearInterval(t)
  }, [])

  const effective: EffectiveTheme = mode === 'auto' ? autoTheme(now) : mode

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = effective
    root.style.colorScheme = effective
    localStorage.setItem(KEY, mode)
  }, [effective, mode])

  const cycle = useCallback(() => {
    setMode((m) => (m === 'auto' ? 'light' : m === 'light' ? 'dark' : 'auto'))
  }, [])

  return { mode, effective, cycle, setMode }
}
