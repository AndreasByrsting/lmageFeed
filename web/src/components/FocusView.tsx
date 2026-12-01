import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { motion } from 'framer-motion'
import { mediaURL, thumbURL } from '../api'
import type { MediaItem } from '../api'
import { X } from '../icons'
import { prettyName } from './FeedItem'

interface Props {
  item: MediaItem
  index: number
  total: number
  onClose: () => void
}

const MIN_ZOOM = 1
const MAX_ZOOM = 5
const EASE = 'cubic-bezier(.22, 1, .36, 1)'

/**
 * Focus overlay.
 *
 * Zoom is applied to the whole card (frame + radius + shadow scale together),
 * never to the bitmap inside it: the transform lives on `.focus-zoom`, which
 * wraps the visual card. Gestures are handled here instead of a library so the
 * same rules hold on desktop (wheel + drag) and mobile (pinch + drag).
 */
export function FocusView({ item, index, total, onClose }: Props) {
  const [loaded, setLoaded] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const [coarse, setCoarse] = useState(false)
  const zoomRef = useRef<HTMLDivElement | null>(null)
  const zoomedFlag = useRef(false)
  const t = useRef({ s: 1, x: 0, y: 0 })
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ dist: number; scale: number } | null>(null)
  const drag = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null)
  const moved = useRef(false)

  const ar = item.w > 0 && item.h > 0 ? item.w / item.h : 0.75
  const isVideo = item.type === 'video'
  const style = { '--ar': ar } as CSSProperties
  const src = mediaURL(item.id, item.mtime)

  useEffect(() => {
    setCoarse(window.matchMedia('(pointer: coarse)').matches)
  }, [])

  const paint = useCallback((animate = false) => {
    const el = zoomRef.current
    if (!el) return
    const { s, x, y } = t.current
    el.style.transition = animate ? `transform .26s ${EASE}` : 'none'
    el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${s})`
    const z = s > 1.01
    if (z !== zoomedFlag.current) {
      zoomedFlag.current = z
      setZoomed(z)
    }
  }, [])

  const clamp = useCallback(() => {
    const el = zoomRef.current
    if (!el) return
    const { s } = t.current
    const mx = Math.max(0, (el.offsetWidth * s - el.offsetWidth) / 2)
    const my = Math.max(0, (el.offsetHeight * s - el.offsetHeight) / 2)
    t.current.x = Math.max(-mx, Math.min(mx, t.current.x))
    t.current.y = Math.max(-my, Math.min(my, t.current.y))
  }, [])

  // Zoom toward a viewport point so whatever is under the cursor / between the
  // fingers stays put.
  const zoomTo = useCallback(
    (next: number, cx: number, cy: number, animate = false) => {
      const el = zoomRef.current
      if (!el) return
      const s2 = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next))
      if (Math.abs(s2 - t.current.s) < 0.0008) return
      const r = el.getBoundingClientRect()
      const dx = cx - (r.left + r.width / 2)
      const dy = cy - (r.top + r.height / 2)
      const qx = (dx - t.current.x) / t.current.s
      const qy = (dy - t.current.y) / t.current.s
      t.current.s = s2
      t.current.x = dx - s2 * qx
      t.current.y = dy - s2 * qy
      if (s2 <= 1.001) {
        t.current.s = 1
        t.current.x = 0
        t.current.y = 0
      }
      clamp()
      paint(animate)
    },
    [clamp, paint],
  )

  const reset = useCallback(
    (animate = true) => {
      t.current = { s: 1, x: 0, y: 0 }
      paint(animate)
    },
    [paint],
  )

  useEffect(() => {
    reset(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id])

  // Wheel zoom: the only thing that scrolls on top of the overlay would be the
  // feed behind it, so every wheel tick is consumed here.
  useEffect(() => {
    if (isVideo) return
    const el = zoomRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) return
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1
      const factor = Math.exp((-e.deltaY * unit) / 420)
      zoomTo(t.current.s * factor, e.clientX, e.clientY)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [item.id, isVideo, zoomTo])

  // Warm the full-size media before the overlay is even opened, so the
  // shared-element transition lands on a decoded frame instead of a blank card.
  useEffect(() => {
    setLoaded(false)
    if (isVideo) return
    let alive = true
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      if (alive) {
        void img.decode().catch(() => undefined).then(() => alive && setLoaded(true))
      }
    }
    img.src = src
    if (img.complete) setLoaded(true)
    return () => {
      alive = false
    }
  }, [src, isVideo])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        const el = zoomRef.current
        if (el) {
          const r = el.getBoundingClientRect()
          zoomTo(t.current.s * 1.25, r.left + r.width / 2, r.top + r.height / 2, true)
        }
      } else if (e.key === '-') {
        e.preventDefault()
        const el = zoomRef.current
        if (el) {
          const r = el.getBoundingClientRect()
          zoomTo(t.current.s / 1.25, r.left + r.width / 2, r.top + r.height / 2, true)
        }
      } else if (e.key === '0') {
        reset()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, reset, zoomTo])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = zoomRef.current
    if (!el) return
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    moved.current = false
    const n = pointers.current.size
    if (n === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, scale: t.current.s }
      drag.current = null
    } else if (n === 1) {
      drag.current = { x: e.clientX, y: e.clientY, tx: t.current.x, ty: t.current.y }
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })

    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1
      zoomTo(pinch.current.scale * (dist / pinch.current.dist), (a.x + b.x) / 2, (a.y + b.y) / 2)
      moved.current = true
      return
    }

    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (Math.hypot(dx, dy) > 6) moved.current = true
    if (t.current.s > 1.01) {
      t.current.x = d.tx + dx
      t.current.y = d.ty + dy
      clamp()
      paint()
    }
  }

  const endPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    if (pointers.current.size === 1) {
      const [a] = [...pointers.current.values()]
      drag.current = { x: a.x, y: a.y, tx: t.current.x, ty: t.current.y }
      return
    }
    if (pointers.current.size > 1) return

    drag.current = null
    if (t.current.s <= 1.02 && (t.current.x !== 0 || t.current.y !== 0 || t.current.s !== 1)) {
      reset()
      return
    }
    if (!moved.current && t.current.s <= 1.01 && !isVideo) onClose()
  }

  return (
    <motion.div
      className="focus"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14, ease: EASE }}
    >
      <div className="focus-mask" onClick={onClose} />

      <motion.div
        layoutId={`media-${item.id}`}
        className="focus-shell"
        style={style as any}
        transition={{ type: 'spring', stiffness: 480, damping: 40, mass: 0.7 }}
      >
        <div
          className={`focus-zoom${zoomed ? ' is-zoomed' : ''}`}
          ref={zoomRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
        >
          <div className={`focus-card${loaded ? ' is-loaded' : ''}`}>
            {!isVideo && !loaded && (
              <img
                className="focus-placeholder"
                src={thumbURL(item.id, item.mtime)}
                alt=""
                aria-hidden="true"
              />
            )}

            <div className="focus-media">
              {isVideo ? (
                <video
                  src={src}
                  controls
                  autoPlay
                  playsInline
                  muted
                  loop
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                />
              ) : (
                <img
                  src={src}
                  alt={item.name}
                  draggable={false}
                  decoding="async"
                  onLoad={() => setLoaded(true)}
                />
              )}
            </div>
          </div>
        </div>
      </motion.div>

      <div className="focus-chrome">
        <div className="focus-top">
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="focus-bottom">
          <div className="focus-meta">
            <div className="crumb">
              {item.folder || '根目录'} {isVideo ? '· 视频' : ''}
            </div>
            <div className="title">{prettyName(item.name)}</div>
            <div className="hint">
              {isVideo
                ? '点击空白退出 · 视频可播放'
                : coarse
                  ? '双指缩放 · 放大后拖动 · 点击空白退出'
                  : '滚轮缩放 · 放大后拖动 · Esc 退出'}
            </div>
          </div>
          <div className="focus-counter">
            {String(index + 1).padStart(2, '0')}
            <small>/ {total || '—'}</small>
          </div>
        </div>
      </div>
    </motion.div>
  )
}
