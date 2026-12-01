import { useCallback, useEffect, useRef, useState } from 'react'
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
const MAX_ZOOM = 6
const EASE = 'cubic-bezier(.22, 1, .36, 1)'
const SWIPE_DISMISS = 90

/**
 * Full-screen viewer.
 *
 * Clicking a photo used to morph it into a floating card first and only then
 * allow zooming, which on a phone meant two gestures before you could read any
 * detail. The viewer now opens straight onto the photo at screen size: pinch or
 * wheel to zoom, drag to pan, tap to step back out. The zoom transform lives on
 * a layer that matches the viewport, so nothing is ever magnified "inside" a
 * fixed frame.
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
  const origin = useRef<{ x: number; y: number } | null>(null)
  const moved = useRef(false)

  const ar = item.w > 0 && item.h > 0 ? item.w / item.h : 0.75
  const isVideo = item.type === 'video'
  const src = mediaURL(item.id, item.mtime)

  useEffect(() => {
    setCoarse(window.matchMedia('(pointer: coarse)').matches)
  }, [])

  // Where `object-fit: contain` actually puts the photo. Pan limits follow this
  // box rather than the viewport so a tall portrait cannot be dragged into the
  // empty letterbox beside it.
  const contentBox = useCallback(() => {
    const el = zoomRef.current
    if (!el) return { w: 0, h: 0 }
    const cw = el.clientWidth
    const ch = el.clientHeight
    let w = cw
    let h = cw / ar
    if (h > ch) {
      h = ch
      w = ch * ar
    }
    return { w, h }
  }, [ar])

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
    const { w, h } = contentBox()
    const mx = Math.max(0, (w * s - el.clientWidth) / 2)
    const my = Math.max(0, (h * s - el.clientHeight) / 2)
    t.current.x = Math.max(-mx, Math.min(mx, t.current.x))
    t.current.y = Math.max(-my, Math.min(my, t.current.y))
  }, [contentBox])

  // Zoom toward a point so whatever is under the cursor or between the fingers
  // stays put. Offsets are measured from the stage centre, which is also the
  // transform origin.
  const zoomTo = useCallback(
    (next: number, cx: number, cy: number, animate = false) => {
      const el = zoomRef.current
      if (!el) return
      const s2 = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next))
      if (Math.abs(s2 - t.current.s) < 0.0008) return
      const ox = cx - el.clientWidth / 2
      const oy = cy - el.clientHeight / 2
      const px = (ox - t.current.x) / t.current.s
      const py = (oy - t.current.y) / t.current.s
      if (s2 <= 1.001) {
        t.current = { s: 1, x: 0, y: 0 }
      } else {
        t.current.s = s2
        t.current.x = ox - s2 * px
        t.current.y = oy - s2 * py
        clamp()
      }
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

  // Wheel zoom. Ctrl+wheel is the trackpad pinch gesture, so it zooms here too
  // instead of being left to the browser.
  useEffect(() => {
    if (isVideo) return
    const el = zoomRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1
      const factor = Math.exp((-e.deltaY * unit) / 420)
      zoomTo(t.current.s * factor, e.clientX, e.clientY)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [item.id, isVideo, zoomTo])

  // Decode the full-size bitmap before the overlay paints, so opening lands on
  // a real frame instead of a stretched thumbnail.
  useEffect(() => {
    setLoaded(false)
    if (isVideo) return
    let alive = true
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      if (alive) {
        void img
          .decode()
          .catch(() => undefined)
          .then(() => alive && setLoaded(true))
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
          zoomTo(t.current.s * 1.25, el.clientWidth / 2, el.clientHeight / 2, true)
        }
      } else if (e.key === '-') {
        e.preventDefault()
        const el = zoomRef.current
        if (el) {
          zoomTo(t.current.s / 1.25, el.clientWidth / 2, el.clientHeight / 2, true)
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
      origin.current = null
    } else if (n === 1) {
      drag.current = { x: e.clientX, y: e.clientY, tx: t.current.x, ty: t.current.y }
      origin.current = { x: e.clientX, y: e.clientY }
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

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    // A pointer the viewer never captured belongs to the video controls.
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    if (pointers.current.size === 1) {
      const [a] = [...pointers.current.values()]
      drag.current = { x: a.x, y: a.y, tx: t.current.x, ty: t.current.y }
      return
    }
    if (pointers.current.size > 1) return

    drag.current = null
    const o = origin.current
    origin.current = null
    const dx = o ? e.clientX - o.x : 0
    const dy = o ? e.clientY - o.y : 0

    if (t.current.s > 1.01) {
      // A tap while zoomed steps back out instead of dismissing the photo.
      if (!moved.current) reset()
      return
    }
    if (!moved.current) {
      onClose()
      return
    }
    // Swipe down on an unzoomed photo: one-handed dismiss.
    if (!isVideo && dy > SWIPE_DISMISS && Math.abs(dy) > Math.abs(dx)) onClose()
  }

  const onPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    drag.current = null
    origin.current = null
  }

  return (
    <motion.div
      className="focus"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15, ease: EASE }}
    >
      <div
        className={`focus-zoom${zoomed ? ' is-zoomed' : ''}${loaded ? ' is-loaded' : ''}`}
        ref={zoomRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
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

      <div className="focus-scrim is-top" />
      <div className="focus-scrim is-bottom" />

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
                ? '视频可播放 · 下滑或点空白退出'
                : coarse
                  ? '双指放大 · 放大后拖动 · 轻点退出'
                  : '滚轮放大 · 放大后拖动 · 点击退出'}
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
