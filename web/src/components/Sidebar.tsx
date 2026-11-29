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

export function Sidebar({ items, activeIndex, total, onJump, onCollapse }: Props) {
  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <span>缩略图</span>
        <button className="icon-btn" onClick={onCollapse} title="收起侧栏" aria-label="收起侧栏">
          <Panel size={14} />
        </button>
      </div>
      <div className="sidebar-list">
        {items.map((item, i) => (
          <Thumb
            key={item.id}
            item={item}
            index={i}
            active={i === activeIndex}
            onClick={() => onJump(i)}
          />
        ))}
      </div>
      <div className="sidebar-foot">
        <span>已载入 {items.length}</span>
        <span>{total ? `共 ${total} 张` : '—'}</span>
      </div>
    </aside>
  )
}
