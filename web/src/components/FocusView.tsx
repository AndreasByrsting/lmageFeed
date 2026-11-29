import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { motion } from 'framer-motion'
import panzoom from '@dermotduffy/panzoom'
import type { PanzoomObject } from '@dermotduffy/panzoom'
import { mediaURL } from '../api'
import type { MediaItem } from '../api'
import { Heart, X } from '../icons'
import { prettyName } from './FeedItem'

interface Props {
  item: MediaItem
  index: number
  total: number
  favorite: boolean
  onClose: () => void
  onFavorite: () => void
}

export function FocusView({
  item,
  index,
  total,
  favorite,
  onClose,
  onFavorite,
}: Props) {
  const [zoomed, setZoomed] = useState(false)
  const mediaRef = useRef<HTMLDivElement | null>(null)
  const pzRef = useRef<PanzoomObject | null>(null)
  const zoomedRef = useRef(false)
  const movedRef = useRef(false)
  const startRef = useRef({ x: 0, y: 0 })
  const ar = item.w > 0 && item.h > 0 ? item.w / item.h : 0.75
  const isVideo = item.type === 'video'
  const style = { '--ar': ar } as CSSProperties

  // panzoom is bound only while the focus overlay is mounted
  useEffect(() => {
    if (isVideo) return
    const el = mediaRef.current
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
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="focus-mask" onClick={onClose} />

      <motion.div
        layoutId={`media-${item.id}`}
        className={`focus-card${zoomed ? ' is-zoomed' : ''}`}
        style={style as any}
        transition={{ type: 'spring', stiffness: 360, damping: 36, mass: 0.85 }}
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
        <div className="focus-media" ref={mediaRef}>
          {isVideo ? (
            <video
              src={mediaURL(item.id)}
              controls
              autoPlay
              playsInline
              muted
              loop
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <img src={mediaURL(item.id)} alt={item.name} draggable={false} />
          )}
        </div>
        {!isVideo && <div className="focus-zoom-hint">双指缩放</div>}

        <motion.button
          className={`fav-big${favorite ? ' is-on' : ''}`}
          aria-label={favorite ? '取消收藏' : '收藏'}
          onClick={(e) => {
            e.stopPropagation()
            onFavorite()
          }}
          onPointerDown={(e) => e.stopPropagation()}
          whileTap={{ scale: 0.86 }}
          animate={favorite ? { scale: [1, 1.16, 1] } : { scale: 1 }}
          transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
        >
          <Heart filled={favorite} size={21} />
        </motion.button>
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
