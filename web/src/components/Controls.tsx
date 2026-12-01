import { motion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { FAV_SCOPE, isFavScope } from '../api'
import type { Folder } from '../api'
import { ChevronDown, FolderIcon, Heart, Lock, Refresh, Shuffle, SortOrder } from '../icons'

interface ControlProps {
  scopeLabel: string
  scopeActive: boolean
  order: 'name' | 'random'
  onScopeClick: () => void
  onOrder: (order: 'name' | 'random') => void
  onRefresh: () => void
}

export function Controls({
  scopeLabel,
  scopeActive,
  order,
  onScopeClick,
  onOrder,
  onRefresh,
}: ControlProps) {
  return (
    <div className="controls">
      <button
        className={`chip${scopeActive ? ' is-active' : ''}`}
        onClick={onScopeClick}
        title="切换浏览范围"
      >
        <FolderIcon size={15} />
        <span className="chip-label">{scopeLabel}</span>
        <ChevronDown size={13} />
      </button>

      <div className="divider" />

      <div className="segmented">
        <button
          className={`chip${order === 'name' ? ' is-active' : ''}`}
          onClick={() => onOrder('name')}
          title="按文件名顺序排列"
        >
          <SortOrder size={14} />
          顺序
        </button>
        <button
          className={`chip${order === 'random' ? ' is-active' : ''}`}
          onClick={() => onOrder('random')}
          title="全局随机，每次进入都不一样"
        >
          <Shuffle size={14} />
          随机
        </button>
      </div>

      <div className="divider" />

      <button className="chip" onClick={onRefresh} title="刷新内容" aria-label="刷新">
        <Refresh size={15} />
      </button>
    </div>
  )
}

interface SheetProps {
  folders: Folder[]
  favCount: number
  scope: string
  total: number
  /** Folder of the item on screen, used to reveal and mark it; null if unknown. */
  current: string | null
  onSelect: (path: string) => void
  onClose: () => void
}

const parentOf = (p: string) => {
  const i = p.lastIndexOf('/')
  return i < 0 ? '' : p.slice(0, i)
}

const ancestorsOf = (p: string) => {
  const out: string[] = []
  let cur = parentOf(p)
  while (cur) {
    out.push(cur)
    cur = parentOf(cur)
  }
  return out
}

export function FolderSheet({
  folders,
  favCount,
  scope,
  total,
  current,
  onSelect,
  onClose,
}: SheetProps) {
  // Every level starts folded, except the chain leading to what is on screen
  // right now — opening the picker should land on the current folder.
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(ancestorsOf(current ?? '')),
  )

  const listRef = useRef<HTMLDivElement | null>(null)
  const currentRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const list = listRef.current
    const row = currentRef.current
    if (!list || !row) return
    const raf = requestAnimationFrame(() => {
      const lb = list.getBoundingClientRect()
      const rb = row.getBoundingClientRect()
      list.scrollTop += rb.top - lb.top - (lb.height - rb.height) / 2
    })
    return () => cancelAnimationFrame(raf)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const { kids, hidden } = useMemo(() => {
    const kids = new Set<string>()
    for (const f of folders) {
      const parent = parentOf(f.path)
      if (parent) kids.add(parent)
    }
    const hidden = new Set<string>()
    for (const f of folders) {
      let p = parentOf(f.path)
      while (p) {
        if (!expanded.has(p)) {
          hidden.add(f.path)
          break
        }
        p = parentOf(p)
      }
    }
    return { kids, hidden }
  }, [folders, expanded])

  const toggle = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  const favActive = isFavScope(scope)

  return (
    <>
      <motion.div
        className="sheet-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
      />
      <motion.div
        className="sheet"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', stiffness: 420, damping: 42 }}
        role="dialog"
        aria-label="选择浏览范围"
      >
        <div className="sheet-grip" />
        <div className="sheet-head">
          <h4>浏览范围</h4>
          <button className="chip" onClick={onClose}>
            关闭
          </button>
        </div>
        <div className="sheet-list" ref={listRef}>
          <div
            className={`sheet-row is-pin${favActive ? ' is-active' : ''}`}
            role="button"
            tabIndex={0}
            onClick={() => onSelect(FAV_SCOPE)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelect(FAV_SCOPE)
              }
            }}
          >
            <span className="tree-tog is-empty" />
            <Heart filled={favActive} size={16} />
            <span className="s-name">我的收藏</span>
            <span className="s-count">{favCount} 项</span>
          </div>

          <div
            className={`sheet-row is-pin${scope === '' ? ' is-active' : ''}${
              current === '' ? ' is-current' : ''
            }`}
            role="button"
            tabIndex={0}
            onClick={() => onSelect('')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelect('')
              }
            }}
          >
            <span className="tree-tog is-empty" />
            <FolderIcon size={16} />
            <span className="s-name">全部影像</span>
            {current === '' && <span className="s-now">当前</span>}
            <span className="s-count">{total} 项</span>
          </div>

          {folders
            .filter((f) => !hidden.has(f.path))
            .map((f) => {
              const hasKids = kids.has(f.path)
              const open = expanded.has(f.path)
              const isCurrent = current != null && current !== '' && f.path === current
              return (
                <div
                  key={f.path}
                  ref={isCurrent ? currentRef : undefined}
                  className={`sheet-row${scope === f.path ? ' is-active' : ''}${
                    isCurrent ? ' is-current' : ''
                  }`}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelect(f.path)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelect(f.path)
                    }
                  }}
                >
                  {hasKids ? (
                    <button
                      className={`tree-tog${open ? '' : ' is-closed'}`}
                      aria-label={open ? '收起子目录' : '展开子目录'}
                      aria-expanded={open}
                      onClick={(e) => {
                        e.stopPropagation()
                        toggle(f.path)
                      }}
                    >
                      <ChevronDown size={13} />
                    </button>
                  ) : (
                    <span className="tree-tog is-empty" />
                  )}
                  <span className="s-indent" style={{ '--depth': f.depth } as CSSProperties} />
                  {f.locked ? <Lock size={16} /> : <FolderIcon size={16} />}
                  <span className="s-name">{f.name}</span>
                  {isCurrent && <span className="s-now">当前</span>}
                  <span className="s-count">{f.locked ? '加密' : `${f.count} 项`}</span>
                </div>
              )
            })}
        </div>
      </motion.div>
    </>
  )
}
