import { useEffect, useState } from 'react'
import type { ImgHTMLAttributes } from 'react'

interface Props extends ImgHTMLAttributes<HTMLImageElement> {
  src: string
  retries?: number
  delay?: number
}

/**
 * Image that retries a few times before giving up. Thumbnails are generated
 * lazily on the server, so the first request for a fresh item can 404 while the
 * worker is still encoding it.
 */
export function RetryImage({ src, retries = 3, delay = 1100, className, ...rest }: Props) {
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    setAttempt(0)
    setLoaded(false)
  }, [src])

  const url = attempt === 0 ? src : `${src}${src.includes('?') ? '&' : '?'}r=${attempt}`

  return (
    <img
      {...rest}
      src={url}
      className={`${className ?? ''}${loaded ? ' is-loaded' : ''}`}
      onLoad={() => setLoaded(true)}
      onError={() => {
        if (attempt < retries) {
          window.setTimeout(() => setAttempt((a) => a + 1), delay)
        }
      }}
    />
  )
}
