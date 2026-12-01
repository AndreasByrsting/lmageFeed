import { memo, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { motion } from 'framer-motion'
import { mediaURL, thumbURL } from '../api'
import type { MediaItem } from '../api'
import { Heart, Play } from '../icons'
import { RetryImage } from './RetryImage'

interface Props {
  item: MediaItem
  index: number
  total: number
  active: boolean
  loaded: boolean
  hidden: boolean
  favorite: boolean
  onOpen: (id: number) => void
  onFavorite: (item: MediaItem) => void
  /** Fired when the original file is confirmed gone from the media root. */
  onGone: (id: number) => void
}

function FeedItemBase({
  item,
  index,
  total,
  active,
  loaded,
  hidden,
  favorite,
  onOpen,
  onFavorite,
  onGone,
}: Props) {
  const [ready, setReady] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const ar = item.w > 0 && item.h > 0 ? item.w / item.h : 0.75

  // A 404 from the media endpoint means the file left the library before the
  // indexer noticed. Probe once so a flaky network never drops a valid photo.
  const checkGone = () => {
    fetch(mediaURL(item.id), { method: 'HEAD', credentials: 'same-origin', cache: 'no-store' })
      .then((res) => {
        if (res.status === 404) onGone(item.id)
      })
      .catch(() => undefined)
  }

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    if (active) {
      const p = v.play()
      if (p && typeof p.catch === 'function') p.catch(() => undefined)
    } else {
      v.pause()
      try {
        v.currentTime = 0
      } catch {
        /* ignore */
      }
    }
  }, [active, loaded])

  const style = { '--ar': ar } as CSSProperties

  return (
    <section className="feed-item" data-index={index} data-id={item.id} style={style as any}>
      <div className="feed-ambient">
        <RetryImage src={thumbURL(item.id, item.mtime)} alt="" aria-hidden="true" />
      </div>

      <motion.div
        layoutId={`media-${item.id}`}
        className={`feed-media${hidden ? ' is-hidden' : ''}`}
        style={style as any}
        transition={{ type: 'spring', stiffness: 380, damping: 38, mass: 0.8 }}
        onClick={() => onOpen(item.id)}
      >
        {loaded ? (
          item.type === 'video' ? (
            <video
              ref={videoRef}
              src={mediaURL(item.id, item.mtime)}
              poster={thumbURL(item.id, item.mtime)}
              muted
              loop
              playsInline
              preload="metadata"
              onLoadedData={() => setReady(true)}
              onError={checkGone}
            />
          ) : (
            <>
              {!ready && <div className="media-skeleton" />}
              <img
                src={mediaURL(item.id, item.mtime)}
                alt={item.name}
                draggable={false}
                decoding="async"
                onLoad={() => setReady(true)}
                onError={() => {
                  setReady(true)
                  checkGone()
                }}
                style={{ opacity: ready ? 1 : 0, transition: 'opacity .5s ease' }}
              />
            </>
          )
        ) : (
          <div className="media-skeleton" />
        )}
      </motion.div>

      {active && (
        <div className={`feed-caption${hidden ? ' is-hidden' : ''}`}>
          <div className="cap-main">
            <div className="cap-folder">{item.folder || '根目录'}</div>
            <div className="cap-name">{prettyName(item.name)}</div>
            <div className="cap-index">
              {String(index + 1).padStart(2, '0')} / {total || '—'}
              {item.type === 'video' && ' · 视频'}
            </div>
          </div>
          <button
            className={`cap-fav${favorite ? ' is-on' : ''}`}
            aria-label={favorite ? '取消收藏' : '收藏'}
            onClick={(e) => {
              e.stopPropagation()
              onFavorite(item)
            }}
          >
            <Heart filled={favorite} size={19} />
          </button>
        </div>
      )}

      {active && item.type === 'video' && (
        <div className="swipe-hint" style={{ bottom: '130px' }}>
          <Play size={12} />
          <span>视频</span>
        </div>
      )}
    </section>
  )
}

export function prettyName(name: string) {
  const base = name.replace(/\.[^.]+$/, '')
  return base.replace(/[-_]+/g, ' ').trim()
}

export const FeedItem = memo(FeedItemBase)
