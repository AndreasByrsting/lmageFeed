import { useEffect, useRef } from 'react'
import { thumbURL } from '../api'
import type { MediaItem } from '../api'
import { Panel, Play } from '../icons'
import { RetryImage } from './RetryImage'

interface Props {
  items: MediaItem[]
  activeIndex: number
  total: number
  onJump: (index: number) => void
  onCollapse: () => void
}

function Thumb({
  item,
  index,
  active,
  onClick,
}: {
  item: MediaItem
  index: number
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      className={`thumb${active ? ' is-active' : ''}`}
      data-idx={index}
      onClick={onClick}
      title={item.path}
      aria-label={item.name}
    >
      <RetryImage src={thumbURL(item.id, item.mtime)} alt="" loading="lazy" retries={4} />
      <span className="num">{index + 1}</span>
      {item.type === 'video' && (
        <span className="vbadge">
          <Play size={9} />
        </span>
      )}
    </button>
  )
}

/** Fraction of the list height where the active thumbnail is parked. */
const FOCUS_AT = 0.42

export function Sidebar({ items, activeIndex, total, onJump, onCollapse }: Props) {
  const listRef = useRef<HTMLDivElement | null>(null)
  const wantTop = useRef(0)
  const raf = useRef(0)

  // Keep the active thumbnail parked on the focus line: the list glides by one
  // row whenever the feed advances, so the highlighted frame walks down the
  // strip instead of jumping around or staying stuck off-screen.
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const row = list.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`)
    if (!row) return
    const max = Math.max(0, list.scrollHeight - list.clientHeight)
    wantTop.current = Math.max(
      0,
      Math.min(max, row.offsetTop + row.offsetHeight / 2 - list.clientHeight * FOCUS_AT),
    )

    if (raf.current) return
    const tick = () => {
      const el = listRef.current
      if (!el) {
        raf.current = 0
        return
      }
      const diff = wantTop.current - el.scrollTop
      if (Math.abs(diff) < 0.5) {
        el.scrollTop = wantTop.current
        raf.current = 0
        return
      }
      el.scrollTop += diff * 0.22
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }, [activeIndex, items.length])

  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <span>缩略图</span>
        <button className="icon-btn" onClick={onCollapse} title="收起侧栏" aria-label="收起侧栏">
          <Panel size={14} />
        </button>
      </div>

      <div className="sidebar-scroll">
        <div className="sidebar-list" ref={listRef}>
          <div className="sidebar-pad" aria-hidden="true" />
          {items.map((item, i) => (
            <Thumb
              key={item.id}
              item={item}
              index={i}
              active={i === activeIndex}
              onClick={() => onJump(i)}
            />
          ))}
          <div className="sidebar-pad" aria-hidden="true" />
        </div>
        <i className="sidebar-focus" aria-hidden="true" />
      </div>

      <div className="sidebar-foot">
        <span>已载入 {items.length}</span>
        <span>{total ? `共 ${total} 张` : '—'}</span>
      </div>
    </aside>
  )
}
