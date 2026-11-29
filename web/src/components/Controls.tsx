import { motion } from 'framer-motion'
import type { CSSProperties } from 'react'
import type { Folder } from '../api'
import { ChevronDown, FolderIcon, ListSort, Lock, Refresh, Shuffle } from '../icons'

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
  scope: string
  total: number
  onSelect: (path: string) => void
  onClose: () => void
}

export function FolderSheet({ folders, scope, total, onSelect, onClose }: SheetProps) {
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
          <button
            className={`sheet-row${scope === '' ? ' is-active' : ''}`}
            onClick={() => onSelect('')}
          >
            <FolderIcon size={17} />
            <span className="s-name">全部影像</span>
            <span className="s-count">{total} 项</span>
          </button>
          {folders.map((f) => (
            <button
              key={f.path}
              className={`sheet-row${scope === f.path ? ' is-active' : ''}`}
              onClick={() => onSelect(f.path)}
            >
              <span className="s-indent" style={{ '--depth': f.depth } as CSSProperties} />
              {f.locked ? <Lock size={16} /> : <FolderIcon size={16} />}
              <span className="s-name">{f.name}</span>
              <span className="s-count">{f.locked ? '加密' : `${f.count} 项`}</span>
            </button>
          ))}
        </div>
      </motion.div>
    </>
  )
}
