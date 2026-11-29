import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, api, isFavScope } from './api'
import type { MediaItem } from './api'

interface Options {
  scope: string
  order: 'name' | 'random'
  seed: number
  sessionStart: number
  version: number
  onLocked: (path: string) => void
}

export function useFeed({ scope, order, seed, sessionStart, version, onLocked }: Options) {
  const [items, setItems] = useState<MediaItem[]>([])
  const [loading, setLoading] = useState(true)
  const [hasMore, setHasMore] = useState(true)
  const [indexing, setIndexing] = useState(false)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const cursor = useRef('')
  const busy = useRef(false)
  const req = useRef(0)
  const lockedRef = useRef(onLocked)
  lockedRef.current = onLocked

  const load = useCallback(
    async (reset: boolean) => {
      if (busy.current) return
      busy.current = true
      const token = ++req.current
      setLoading(true)
      try {
        const res = await api.feed({
          scope: isFavScope(scope) ? 'fav' : scope ? 'folder' : 'all',
          folder: isFavScope(scope) ? '' : scope,
          order,
          seed,
          sessionStart,
          cursor: reset ? undefined : cursor.current || undefined,
        })
        if (token !== req.current) return
        cursor.current = res.nextCursor || ''
        setItems((prev) => {
          if (reset) return res.items
          const seen = new Set(prev.map((p) => p.id))
          return [...prev, ...res.items.filter((i) => !seen.has(i.id))]
        })
        setHasMore(res.hasMore)
        setIndexing(res.indexing)
        setTotal(res.total)
        setError(null)
      } catch (e) {
        if (token !== req.current) return
        if (e instanceof ApiError && e.code === 'locked') {
          lockedRef.current(scope)
          setError('locked')
        } else {
          setError(e instanceof Error ? e.message : '加载失败')
        }
      } finally {
        if (token === req.current) {
          busy.current = false
          setLoading(false)
        }
      }
    },
    [scope, order, seed, sessionStart],
  )

  useEffect(() => {
    req.current++
    cursor.current = ''
    busy.current = false
    setItems([])
    setHasMore(true)
    void load(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, version])

  const loadMore = useCallback(() => {
    if (hasMore && !busy.current) void load(false)
  }, [hasMore, load])

  return {
    items,
    loading,
    hasMore,
    indexing,
    total,
    error,
    loadMore,
    reload: () => void load(true),
    setItems,
  }
}
