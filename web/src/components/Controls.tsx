import { motion } from 'framer-motion'
import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { FAV_SCOPE, isFavScope } from '../api'
import type { Folder } from '../api'
import { ChevronDown, FolderIcon, Heart, ListSort, Lock, Refresh, Shuffle } from '../icons'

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
          title="按文件名排序"
        >
          <ListSort size={14} />
          按名
        </button>
        <button
          className={`chip${order === 'random' ? ' is-active' : ''}`}
          onClick={() => onOrder('random')}
          title="会话内稳定的随机顺序"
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
  onSelect: (path: string) => void
  onClose: () => void
}

const parentOf = (p: string) => {
  const i = p.lastIndexOf('/')
  return i < 0 ? '' : p.slice(0, i)
}

export function FolderSheet({ folders, favCount, scope, total, onSelect, onClose }: SheetProps) {
  // Only top level is expanded by default; deep trees stay scannable.
  const [collapsed, setCollapsed] = useState<Set<string>>(
    () => new Set(folders.filter((f) => f.depth > 0).map((f) => f.path)),
  )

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
        if (collapsed.has(p)) {
          hidden.add(f.path)
          break
        }
        p = parentOf(p)
      }
    }
    return { kids, hidden }
  }, [folders, collapsed])

  const toggle = (path: string) => {
    setCollapsed((prev) => {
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
        <div className="sheet-list">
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
            className={`sheet-row is-pin${scope === '' ? ' is-active' : ''}`}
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
            <span className="s-count">{total} 项</span>
          </div>

          {folders
            .filter((f) => !hidden.has(f.path))
            .map((f) => {
              const hasKids = kids.has(f.path)
              const open = !collapsed.has(f.path)
              return (
                <div
                  key={f.path}
                  className={`sheet-row${scope === f.path ? ' is-active' : ''}`}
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
                  <span className="s-count">{f.locked ? '加密' : `${f.count} 项`}</span>
                </div>
              )
            })}
        </div>
      </motion.div>
    </>
  )
}
