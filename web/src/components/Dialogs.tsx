import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { motion } from 'framer-motion'
import { ApiError } from '../api'
import { Spinner } from '../icons'

interface DialogProps {
  eyebrow?: string
  title: string
  description?: ReactNode
  onClose: () => void
  children: ReactNode
}

export function Dialog({ eyebrow, title, description, onClose, children }: DialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <motion.div
        className="modal"
        initial={{ opacity: 0, y: 14, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.99 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h3>{title}</h3>
        {description && <p>{description}</p>}
        {children}
      </motion.div>
    </div>
  )
}

interface PasswordProps {
  eyebrow?: string
  title: string
  description?: ReactNode
  submitLabel?: string
  footer?: ReactNode
  onSubmit: (password: string) => Promise<void>
  onClose: () => void
}

export function PasswordDialog({
  eyebrow,
  title,
  description,
  submitLabel = '确认',
  footer,
  onSubmit,
  onClose,
}: PasswordProps) {
  const [pw, setPw] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus(), 120)
    return () => window.clearTimeout(t)
  }, [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!pw) {
      setError('请输入密码')
      return
    }
    setBusy(true)
    setError('')
    try {
      await onSubmit(pw)
      setPw('')
    } catch (err) {
      if (err instanceof ApiError) setError(err.message)
      else setError('验证失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog eyebrow={eyebrow} title={title} description={description} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="pw">密码</label>
          <input
            id="pw"
            ref={inputRef}
            type="password"
            value={pw}
            autoComplete="current-password"
            onChange={(e) => {
              setPw(e.target.value)
              setError('')
            }}
            placeholder="••••••"
          />
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? <Spinner size={16} /> : submitLabel}
          </button>
        </div>
      </form>
      {footer && <div className="modal-foot">{footer}</div>}
    </Dialog>
  )
}
