import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { motion } from 'framer-motion'
import { ApiError, api } from '../api'
import { Lock, Spinner } from '../icons'

interface Props {
  onPass: () => void
}

/**
 * Full-screen lock shown before anything else when the owner enabled the
 * site-wide access password. It is not a modal: there is nothing behind it.
 */
export function GateScreen({ onPass }: Props) {
  const [pw, setPw] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus(), 180)
    return () => window.clearTimeout(t)
  }, [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!pw) {
      setError('请输入访问密码')
      return
    }
    setBusy(true)
    setError('')
    try {
      await api.gateUnlock(pw)
      setPw('')
      onPass()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '验证失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="gate">
      <motion.form
        className="gate-card"
        onSubmit={submit}
        initial={{ opacity: 0, y: 16, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="gate-mark">
          <Lock size={19} />
        </div>
        <div className="eyebrow">受保护的影像库</div>
        <h1>访问验证</h1>
        <p className="gate-sub">此站点已开启访问密码，输入后即可浏览全部影像。</p>

        <div className="field">
          <label htmlFor="gate-pw">访问密码</label>
          <input
            id="gate-pw"
            ref={inputRef}
            type="password"
            value={pw}
            autoComplete="current-password"
            placeholder="••••••"
            onChange={(e) => {
              setPw(e.target.value)
              setError('')
            }}
          />
        </div>

        {error && <div className="form-error">{error}</div>}

        <button type="submit" className="btn btn-primary gate-submit" disabled={busy}>
          {busy ? <Spinner size={16} /> : '进入影像流'}
        </button>

        <div className="gate-foot">ImageFeed · 私人影像终端</div>
      </motion.form>
    </div>
  )
}
