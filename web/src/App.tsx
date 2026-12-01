import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { GATE_EVENT, api, isFavScope, mediaURL } from './api'
import type { Folder, IndexStatus, MediaItem } from './api'
import { useTheme } from './theme'
import type { ThemeMode } from './theme'
import { useFeed } from './useFeed'
import { Admin } from './components/Admin'
import { Controls, FolderSheet } from './components/Controls'
import { PasswordDialog } from './components/Dialogs'
import { Feed } from './components/Feed'
import { FocusView } from './components/FocusView'
import { GateScreen } from './components/Gate'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { Panel, Spinner } from './icons'

const randomSeed = () => Math.floor(Math.random() * 2_000_000_000)
const DEFAULT_PRELOAD = 3
const ORDER_KEY = 'imagefeed.order'

type SortOrder = 'name' | 'random'

/** Random unless the visitor explicitly picked the fixed order before. */
function readOrder(): SortOrder {
  return localStorage.getItem(ORDER_KEY) === 'name' ? 'name' : 'random'
}

type GateState = 'checking' | 'locked' | 'open'

/**
 * The site password sits in front of everything: the feed only mounts once the
 * backend says this browser is allowed in.
 */
export default function App() {
  const { mode, cycle } = useTheme()
  const [gate, setGate] = useState<GateState>('checking')

  useEffect(() => {
    let alive = true
    api
      .gateStatus()
      .then((s) => {
        if (alive) setGate(s.required && !s.passed ? 'locked' : 'open')
      })
      .catch(() => {
        // Backend unreachable: let the stream surface its own error banner.
        if (alive) setGate('open')
      })
    return () => {
      alive = false
    }
  }, [])

  // Any request rejected for a missing gate pass (e.g. the owner changed the
  // password in another tab) sends the visitor back to the lock screen.
  useEffect(() => {
    const lock = () => setGate('locked')
    window.addEventListener(GATE_EVENT, lock)
    return () => window.removeEventListener(GATE_EVENT, lock)
  }, [])

  if (gate === 'checking') {
    return (
      <div className="gate gate-boot">
        <Spinner size={22} />
      </div>
    )
  }

  if (gate === 'locked') {
    return <GateScreen onPass={() => setGate('open')} />
  }

  return <Stream mode={mode} onTheme={cycle} />
}

interface StreamProps {
  mode: ThemeMode
  onTheme: () => void
}

function Stream({ mode, onTheme }: StreamProps) {
  const [collapsed, setCollapsed] = useState(false)
  const [scope, setScope] = useState('')
  // Random first: opening the site on the same photo every time is dull, and a
  // fresh seed per page load makes the entry point different on every visit.
  const [order, setOrder] = useState<SortOrder>(readOrder)
  const [seed, setSeed] = useState(randomSeed)
  const sessionStart = useRef(Math.floor(Date.now() / 1000) + 2)
  const [version, setVersion] = useState(0)

  const [folders, setFolders] = useState<Folder[]>([])
  const [favCount, setFavCount] = useState(0)
  const [indexStatus, setIndexStatus] = useState<IndexStatus | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [focusId, setFocusId] = useState<number | null>(null)
  const [favorites, setFavorites] = useState<Record<number, boolean>>({})
  const [scrollTarget, setScrollTarget] = useState<{ index: number; nonce: number } | null>(null)

  const [sheetOpen, setSheetOpen] = useState(false)
  const [lockedPath, setLockedPath] = useState<string | null>(null)
  const [pendingScope, setPendingScope] = useState<string | null>(null)
  const [loginOpen, setLoginOpen] = useState(false)
  const [adminOpen, setAdminOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const toastTimer = useRef(0)
  const notify = useCallback((message: string) => {
    setToast(message)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2600)
  }, [])

  const loadFolders = useCallback(async () => {
    try {
      const res = await api.folders()
      setFolders(res.folders)
      setFavCount(res.favorites)
    } catch {
      /* transient */
    }
  }, [])

  const feed = useFeed({
    scope,
    order,
    seed,
    sessionStart: sessionStart.current,
    version,
    onLocked: (p) => {
      setPendingScope(null)
      setLockedPath(p)
    },
  })

  useEffect(() => {
    void loadFolders()
  }, [loadFolders, version])

  // index status polling (cheap) + auto refresh when a scan finishes
  useEffect(() => {
    let alive = true
    const tick = async () => {
      try {
        const s = await api.indexStatus()
        if (alive) setIndexStatus(s)
      } catch {
        /* ignore */
      }
    }
    void tick()
    const t = window.setInterval(tick, 2600)
    return () => {
      alive = false
      window.clearInterval(t)
    }
  }, [])

  // A scan almost always finishes between two polls, so watching for the
  // scanning→ready edge misses it. Comparing `finishedAt` catches every pass,
  // which is what makes deleted photos disappear from the stream on their own.
  const lastScanAt = useRef(0)
  const sawScanning = useRef(false)
  useEffect(() => {
    const s = indexStatus
    if (!s) return
    if (s.state === 'scanning') {
      sawScanning.current = true
      return
    }
    if (s.finishedAt <= 0 || s.finishedAt === lastScanAt.current) return
    // The first payload of a fresh page load is history, not a new scan.
    const first = lastScanAt.current === 0 && !sawScanning.current
    lastScanAt.current = s.finishedAt
    sawScanning.current = false
    if (first) return
    // Keep the current shuffle: a background rescan must not re-deal the deck.
    sessionStart.current = Math.floor(Date.now() / 1000) + 1
    setVersion((v) => v + 1)
  }, [indexStatus?.finishedAt, indexStatus?.state])

  const items = isFavScope(scope)
    ? feed.items.filter((i) => favorites[i.id] ?? i.fav)
    : feed.items

  const focusIndex = focusId != null ? items.findIndex((i) => i.id === focusId) : -1
  const focusItem = focusIndex >= 0 ? items[focusIndex] : null

  useEffect(() => {
    if (focusId != null && focusIndex < 0) setFocusId(null)
  }, [focusId, focusIndex])

  // Items can shrink under the cursor when files vanish; keep the page in range.
  useEffect(() => {
    setActiveIndex((i) => Math.min(i, Math.max(0, items.length - 1)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length])

  // Decode the neighbours' originals in the background: opening a card then
  // presents a ready bitmap instead of waiting on a multi-megabyte fetch.
  useEffect(() => {
    const around = items.slice(Math.max(0, activeIndex - 1), activeIndex + 2)
    const warm: HTMLImageElement[] = []
    for (const it of around) {
      if (it.type !== 'image') continue
      const img = new Image()
      img.decoding = 'async'
      img.src = mediaURL(it.id, it.mtime)
      warm.push(img)
    }
    return () => {
      for (const img of warm) img.src = ''
    }
  }, [items, activeIndex])

  const isFavorite = (item: MediaItem) => favorites[item.id] ?? item.fav

  const toggleFavorite = async (item: MediaItem) => {
    const next = !isFavorite(item)
    setFavorites((f) => ({ ...f, [item.id]: next }))
    try {
      await api.favorite(item.id, next)
      setFavCount((n) => Math.max(0, n + (next ? 1 : -1)))
    } catch {
      setFavorites((f) => ({ ...f, [item.id]: !next }))
      notify('收藏没有保存成功')
    }
  }

  const applyScope = useCallback(
    (path: string) => {
      setFocusId(null)
      setScope(path)
      setSeed(randomSeed())
      setActiveIndex(0)
      setSheetOpen(false)
    },
    [],
  )

  const requestScope = (path: string) => {
    const target = path ? folders.find((f) => f.path === path) : undefined
    if (path && target?.locked) {
      setPendingScope(path)
      setLockedPath(path)
      setSheetOpen(false)
      return
    }
    applyScope(path)
  }

  const changeOrder = (next: SortOrder) => {
    if (next === order) return
    localStorage.setItem(ORDER_KEY, next)
    setFocusId(null)
    setOrder(next)
    setSeed(randomSeed())
    setActiveIndex(0)
  }

  const refresh = () => {
    sessionStart.current = Math.floor(Date.now() / 1000) + 1
    setSeed(randomSeed())
    setVersion((v) => v + 1)
    notify(order === 'random' ? '已重新洗牌' : '已刷新内容')
  }

  const handleUnlock = async (password: string) => {
    const path = lockedPath
    if (path == null) return
    await api.unlock(path, password)
    setLockedPath(null)
    if (pendingScope != null) {
      applyScope(pendingScope)
      setPendingScope(null)
    }
    setVersion((v) => v + 1)
    void loadFolders()
    notify('已解锁')
  }

  const openAdmin = async () => {
    try {
      const me = await api.me()
      if (me.admin) setAdminOpen(true)
      else setLoginOpen(true)
    } catch {
      setLoginOpen(true)
    }
  }

  const handleAdminLogin = async (password: string) => {
    await api.adminLogin(password)
    setLoginOpen(false)
    setAdminOpen(true)
  }

  const exitAdmin = async () => {
    try {
      await api.adminLogout()
    } catch {
      /* ignore */
    }
    setAdminOpen(false)
    setVersion((v) => v + 1)
    void loadFolders()
    notify('已退出管理后台')
  }

  const preload = indexStatus?.preload ?? DEFAULT_PRELOAD
  const scopeLabel = isFavScope(scope)
    ? '我的收藏'
    : scope
      ? scope.split('/').slice(-1)[0]
      : '全部影像'
  // Folder of the item on screen: the picker reveals it and marks it.
  const currentFolder = items[activeIndex]?.folder ?? null
  const progress = feed.items.length ? ((activeIndex + 1) / feed.items.length) * 100 : 0
  // Wording has to survive both shapes of a pass: a first scan has no
  // denominator until files turn up (so it reports a running count), while a
  // re-scan knows the library size up front and can show a real ratio. Before
  // this, the banner could sit on "0 / 0" for as long as the counting pass ran.
  const indexingText = !indexStatus
    ? '正在建立索引'
    : indexStatus.total > indexStatus.scanned
      ? `正在建立索引 ${indexStatus.scanned} / ${indexStatus.total}`
      : indexStatus.scanned > 0
        ? `正在建立索引 · 已处理 ${indexStatus.scanned} 个`
        : '正在清点媒体目录…'
  const stalled = !!indexStatus?.indexing && (indexStatus.idle ?? 0) >= 45

  return (
    <div className={`app${collapsed ? ' sidebar-collapsed' : ''}`}>
      <Sidebar
        items={items}
        activeIndex={activeIndex}
        total={feed.total}
        onJump={(index) => {
          setFocusId(null)
          setScrollTarget({ index, nonce: Date.now() })
        }}
        onCollapse={() => setCollapsed(true)}
      />

      <main className="stage">
        <div className="progress-rail">
          <i style={{ width: `${progress}%` }} />
        </div>

        <TopBar mode={mode} onTheme={onTheme} onAdmin={() => void openAdmin()} count={feed.total} />

        {collapsed && (
          <button
            className="icon-btn sidebar-toggle"
            onClick={() => setCollapsed(false)}
            title="展开侧栏"
          >
            <Panel size={16} />
          </button>
        )}

        {indexStatus?.indexing && (
          <div className={`index-banner${stalled ? ' is-stalled' : ''}`}>
            <Spinner size={13} />
            {indexingText}
            {stalled && <span className="index-idle">· {indexStatus.idle}s 没有进展</span>}
          </div>
        )}

        {feed.error && feed.error !== 'locked' && (
          <div className="index-banner" style={{ borderColor: 'var(--accent-line)' }}>
            {feed.error}
          </div>
        )}

        <Feed
          items={items}
          activeIndex={activeIndex}
          preload={preload}
          focusId={focusId}
          favorites={favorites}
          loading={feed.loading}
          indexing={!!indexStatus?.indexing}
          indexText={indexingText}
          resetKey={`${scope}|${order}|${seed}|${version}`}
          scrollTarget={scrollTarget}
          onActiveIndex={setActiveIndex}
          onOpen={(id) => setFocusId(id)}
          onFavorite={(item) => void toggleFavorite(item)}
          onGone={(id) => {
            // The file is gone from disk but the row is still live: drop it from
            // the stream right away and let the next scan settle the index.
            feed.setItems((prev) => prev.filter((i) => i.id !== id))
            setFavorites((f) => {
              if (!(id in f)) return f
              const next = { ...f }
              delete next[id]
              return next
            })
            notify('有素材已不存在，已从影像流移除')
          }}
          onLoadMore={feed.loadMore}
        />

        <Controls
          scopeLabel={scopeLabel}
          scopeActive={scope !== ''}
          order={order}
          onScopeClick={() => setSheetOpen(true)}
          onOrder={changeOrder}
          onRefresh={refresh}
        />
      </main>

      <AnimatePresence>
        {focusItem && (
          <FocusView
            key="focus"
            item={focusItem}
            index={focusIndex}
            total={items.length}
            onClose={() => setFocusId(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {sheetOpen && (
          <FolderSheet
            key="sheet"
            folders={folders}
            favCount={favCount}
            scope={scope}
            total={indexStatus?.media ?? feed.total}
            current={currentFolder}
            onSelect={requestScope}
            onClose={() => setSheetOpen(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {lockedPath != null && (
          <PasswordDialog
            key="unlock"
            eyebrow="受保护的路径"
            title="需要密码"
            description={
              <>
                <span style={{ color: 'var(--text-dim)' }}>{lockedPath || '根目录'}</span>{' '}
                已设置访问密码，验证后本次会话内可见。
              </>
            }
            submitLabel="解锁"
            onSubmit={handleUnlock}
            onClose={() => {
              setLockedPath(null)
              setPendingScope(null)
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {loginOpen && (
          <PasswordDialog
            key="admin-login"
            eyebrow="管理后台"
            title="管理员登录"
            description="输入 ADMIN_PASSWORD 环境变量中的密码。"
            submitLabel="进入"
            footer={
              <a
                className="repo-link"
                href="https://github.com/AndreasByrsting/lmageFeed"
                target="_blank"
                rel="noreferrer noopener"
              >
                在 GitHub 点个 star
              </a>
            }
            onSubmit={handleAdminLogin}
            onClose={() => setLoginOpen(false)}
          />
        )}
      </AnimatePresence>

      {adminOpen && (
        <Admin
          onExit={() => void exitAdmin()}
          onRulesChanged={() => {
            void loadFolders()
            setVersion((v) => v + 1)
          }}
          notify={notify}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
