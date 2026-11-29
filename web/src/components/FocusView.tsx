import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { motion } from 'framer-motion'
import panzoom from '@dermotduffy/panzoom'
import type { PanzoomObject } from '@dermotduffy/panzoom'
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

export function FocusView({ item, index, total, onClose }: Props) {
  const [zoomed, setZoomed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const pzRef = useRef<PanzoomObject | null>(null)
  const zoomedRef = useRef(false)
  const movedRef = useRef(false)
  const startRef = useRef({ x: 0, y: 0 })
  const ar = item.w > 0 && item.h > 0 ? item.w / item.h : 0.75
  const isVideo = item.type === 'video'
  const style = { '--ar': ar } as CSSProperties
  const src = mediaURL(item.id)

  // Zooming scales the whole card (frame, radius, shadow), not the media inside it.
  useEffect(() => {
    if (isVideo) return
    const el = cardRef.current
    if (!el) return
    const pz = panzoom(el, {
      minZoom: 1,
      maxZoom: 4,
      step: 0.3,
      panOnlyWhenZoomed: true,
      contain: 'outside',
      cursor: 'default',
      handleStartEvent: (event: Event) => {
        event.preventDefault()
      },
    })
    pzRef.current = pz

    const sync = () => {
      const z = pz.getScale() > 1.005
      if (z !== zoomedRef.current) {
        zoomedRef.current = z
        setZoomed(z)
      }
      if (!z && pz.getPan().x !== 0) {
        pz.pan(0, 0, { animate: true })
      }
    }
    el.addEventListener('panzoomzoom', sync)
    el.addEventListener('panzoomend', sync)
    return () => {
      el.removeEventListener('panzoomzoom', sync)
      el.removeEventListener('panzoomend', sync)
      pz.destroy()
      pzRef.current = null
      zoomedRef.current = false
    }
  }, [item.id, isVideo])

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
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const handleClick = () => {
    if (isVideo) return
    if (zoomedRef.current || movedRef.current) return
    onClose()
  }

  return (
    <motion.div
      className="focus"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="focus-mask" onClick={onClose} />

      <motion.div
        layoutId={`media-${item.id}`}
        className="focus-shell"
        style={style as any}
        transition={{ type: 'spring', stiffness: 480, damping: 40, mass: 0.7 }}
      >
        <div
          className={`focus-card${zoomed ? ' is-zoomed' : ''}${loaded ? ' is-loaded' : ''}`}
          ref={cardRef}
          onClick={handleClick}
          onPointerDown={(e) => {
            startRef.current = { x: e.clientX, y: e.clientY }
            movedRef.current = false
          }}
          onPointerMove={(e) => {
            if (Math.hypot(e.clientX - startRef.current.x, e.clientY - startRef.current.y) > 8) {
              movedRef.current = true
            }
          }}
        >
          {!isVideo && !loaded && (
            <img className="focus-placeholder" src={thumbURL(item.id, item.mtime)} alt="" aria-hidden="true" />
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
          {!isVideo && <div className="focus-zoom-hint">双指缩放</div>}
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
            <div className="hint">{isVideo ? '点击空白退出 · 视频可播放' : '点击空白退出 · 双指缩放'}</div>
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
