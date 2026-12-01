import { useCallback, useEffect, useRef } from 'react'
import type { MediaItem } from '../api'
import { FeedItem } from './FeedItem'
import { Spinner } from '../icons'

interface Props {
  items: MediaItem[]
  activeIndex: number
  preload: number
  focusId: number | null
  favorites: Record<number, boolean>
  loading: boolean
  indexing: boolean
  indexText?: string
  resetKey: string
  scrollTarget: { index: number; nonce: number } | null
  onActiveIndex: (i: number) => void
  onOpen: (id: number) => void
  onFavorite: (item: MediaItem) => void
  onGone: (id: number) => void
  onLoadMore: () => void
}

export function Feed({
  items,
  activeIndex,
  preload,
  focusId,
  favorites,
  loading,
  indexing,
  indexText,
  resetKey,
  scrollTarget,
  onActiveIndex,
  onOpen,
  onFavorite,
  onGone,
  onLoadMore,
}: Props) {
  const ref = useRef<HTMLDivElement | null>(null)
  const raf = useRef(0)
  const focusRef = useRef(focusId)
  focusRef.current = focusId

  const handleScroll = useCallback(() => {
    if (raf.current) return
    raf.current = window.requestAnimationFrame(() => {
      raf.current = 0
      const el = ref.current
      if (!el) return
      const h = el.clientHeight || 1
      const idx = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / h)))
      onActiveIndex(idx)
    })
  }, [items.length, onActiveIndex])

  // Wheel paging: one gesture = exactly one page.
  //
  // Native wheel + mandatory snap makes a fast multi-notch spin scroll a few
  // hundred pixels first and only then snap, which looks like the photo slides
  // down and then the next one loads. Instead every tick is swallowed and the
  // accumulated delta is turned into a single smooth page step, locked until the
  // animation settles.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let acc = 0
    let until = 0

    const page = (dir: number) => {
      const h = el.clientHeight || 1
      const last = Math.max(0, Math.ceil((el.scrollHeight - h) / h))
      const at = Math.round(el.scrollTop / h)
      const next = Math.max(0, Math.min(last, at + dir))
      if (next === at) return
      until = performance.now() + 380
      el.scrollTo({ top: next * h, behavior: 'smooth' })
    }

    const onWheel = (e: WheelEvent) => {
      if (focusRef.current != null) return
      if (e.ctrlKey || e.metaKey || e.shiftKey) return
      e.preventDefault()
      const now = performance.now()
      if (now < until) {
        acc = 0
        return
      }
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1
      const dy = e.deltaY * unit
      if (!dy) return
      if (Math.sign(dy) !== Math.sign(acc)) acc = 0
      acc += dy
      // 36px ≈ one Firefox wheel line-step (deltaMode 1 → 3 lines) and well
      // under one Chrome notch (100), so a single notch always advances a page.
      if (Math.abs(acc) < 36) return
      const dir = acc > 0 ? 1 : -1
      acc = 0
      page(dir)
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // reset to the first item whenever the query changes
  useEffect(() => {
    const el = ref.current
    if (el) el.scrollTop = 0
    onActiveIndex(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey])

  // imperative jumps (sidebar / folder switch)
  useEffect(() => {
    const el = ref.current
    if (!el || !scrollTarget) return
    el.scrollTo({ top: scrollTarget.index * el.clientHeight, behavior: 'auto' })
    onActiveIndex(scrollTarget.index)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollTarget?.nonce])

  // prefetch the next page before the user reaches the end
  useEffect(() => {
    if (!items.length) return
    if (activeIndex >= items.length - 3) onLoadMore()
  }, [activeIndex, items.length, onLoadMore])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (focusId) return
      const el = ref.current
      if (!el) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      const h = el.clientHeight
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault()
        el.scrollBy({ top: h, behavior: 'smooth' })
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault()
        el.scrollBy({ top: -h, behavior: 'smooth' })
      } else if (e.key === 'Home') {
        e.preventDefault()
        el.scrollTo({ top: 0, behavior: 'smooth' })
      } else if (e.key === 'End' && items.length) {
        e.preventDefault()
        el.scrollTo({ top: (items.length - 1) * h, behavior: 'smooth' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focusId, items.length])

  return (
    <div className="feed" ref={ref} onScroll={handleScroll}>
      {items.map((item, i) => (
        <FeedItem
          key={item.id}
          item={item}
          index={i}
          total={items.length}
          active={i === activeIndex}
          loaded={Math.abs(i - activeIndex) <= preload}
          hidden={focusId === item.id}
          favorite={favorites[item.id] ?? item.fav}
          onOpen={onOpen}
          onFavorite={onFavorite}
          onGone={onGone}
        />
      ))}

      {!items.length && !loading && (
        <div className="empty-state">
          <div>
            <div className="es-title">{indexing ? '正在建立索引' : '这里还没有影像'}</div>
            <div>
              {indexing
                ? indexText || '正在扫描媒体目录，稍等片刻即可开始浏览'
                : '把图片放进挂载目录，然后在管理后台点一次「重新扫描」'}
            </div>
          </div>
        </div>
      )}

      {!items.length && loading && (
        <div className="empty-state">
          <div style={{ display: 'grid', placeItems: 'center', gap: 10 }}>
            <Spinner size={22} />
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>载入中</div>
          </div>
        </div>
      )}

      {!!items.length && loading && (
        <div
          style={{
            position: 'absolute',
            bottom: 76,
            left: '50%',
            transform: 'translateX(-50%)',
            color: 'var(--muted)',
            zIndex: 24,
          }}
        >
          <Spinner size={18} />
        </div>
      )}
    </div>
  )
}
