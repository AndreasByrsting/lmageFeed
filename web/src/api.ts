export type ScopeKind = 'all' | 'folder' | 'fav'

/** Sentinel scope meaning "only favourites"; never a real folder path. */
export const FAV_SCOPE = '__fav__'

export const isFavScope = (scope: string) => scope === FAV_SCOPE

export type MediaKind = 'image' | 'video'

export interface MediaItem {
  id: number
  path: string
  name: string
  folder: string
  type: MediaKind
  w: number
  h: number
  duration?: number
  mtime: number
  indexedAt: number
  fav: boolean
}

export interface FeedResponse {
  items: MediaItem[]
  nextCursor: string
  hasMore: boolean
  indexing: boolean
  indexState: string
  total: number
}

export interface Folder {
  path: string
  name: string
  count: number
  cover?: number
  locked?: boolean
  depth: number
}

export interface IndexStatus {
  state: 'idle' | 'scanning' | 'ready' | 'error'
  total: number
  scanned: number
  added: number
  updated: number
  removed: number
  errors: number
  /** Unix second of the last progress write. */
  progressAt: number
  /** Seconds the running scan has gone without progress (0 when not scanning). */
  idle: number
  startedAt: number
  finishedAt: number
  message?: string
  indexing: boolean
  media: number
  preload?: number
}

export interface AdminFolder {
  path: string
  name: string
  depth: number
  count: number
  direct: number
  visible: boolean
  requirePassword: boolean
  hasPassword: boolean
  inherit: boolean
  ruleExists: boolean
  effectiveHidden: boolean
  locked: boolean
}

export interface AdminStatus {
  index: Omit<IndexStatus, 'indexing' | 'media'>
  stats: { media: number; folders: number; favorites: number; deleted: number; indexed: number }
  mediaRoot: string
  dataDir: string
  preloadCount: number
  defaultPassword: boolean
  gate: { enabled: boolean; updatedAt: number }
  schedule: ScheduleStatus
}

/** Recurring full scan policy driven by a cron expression. */
export interface ScheduleStatus {
  cron: string
  enabled: boolean
  valid: boolean
  error?: string
  nextRun: number
  lastRun: number
  running: boolean
}

/** Site-wide access password state. */
export interface GateStatus {
  required: boolean
  passed: boolean
}

/** Fired when any request is rejected because the site password is missing. */
export const GATE_EVENT = 'imagefeed:gate'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    ...init,
  })
  if (!res.ok) {
    let code = 'error'
    let message = res.statusText
    try {
      const body = await res.json()
      code = body.error ?? code
      message = body.message ?? message
    } catch {
      /* ignore */
    }
    // The password changed (or the pass was revoked): bounce back to the lock screen.
    if (res.status === 401 && code === 'gate_required') {
      window.dispatchEvent(new Event(GATE_EVENT))
    }
    throw new ApiError(res.status, code, message)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export interface FeedParams {
  scope: ScopeKind
  folder: string
  order: 'name' | 'random'
  seed: number
  sessionStart: number
  cursor?: string
  limit?: number
}

export const api = {
  gateStatus() {
    return request<GateStatus>('/api/gate')
  },
  gateUnlock(password: string) {
    return request<{ ok: boolean }>('/api/gate', {
      method: 'POST',
      body: JSON.stringify({ password }),
    })
  },
  adminSetGate(password: string) {
    return request<{ ok: boolean; enabled: boolean }>('/api/admin/gate', {
      method: 'PUT',
      body: JSON.stringify({ password }),
    })
  },
  adminClearGate() {
    return request<{ ok: boolean; enabled: boolean }>('/api/admin/gate', { method: 'DELETE' })
  },
  setSchedule(cron: string, enabled: boolean) {
    return request<ScheduleStatus>('/api/admin/schedule', {
      method: 'PUT',
      body: JSON.stringify({ cron, enabled }),
    })
  },
  feed(p: FeedParams) {
    const q = new URLSearchParams({
      scope: p.scope,
      order: p.order,
      seed: String(p.seed),
      session_start: String(p.sessionStart),
      limit: String(p.limit ?? 24),
    })
    if (p.scope === 'folder' && p.folder) q.set('folder', p.folder)
    if (p.cursor) q.set('cursor', p.cursor)
    return request<FeedResponse>(`/api/feed?${q.toString()}`)
  },
  folders() {
    return request<{ folders: Folder[]; favorites: number }>('/api/folders')
  },
  indexStatus() {
    return request<IndexStatus>('/api/index-status')
  },
  unlock(path: string, password: string) {
    return request<{ ok: boolean }>('/api/unlock', {
      method: 'POST',
      body: JSON.stringify({ path, password }),
    })
  },
  favorite(id: number, on: boolean) {
    return request<{ ok: boolean; fav: boolean }>(`/api/favorite/${id}`, {
      method: on ? 'POST' : 'DELETE',
    })
  },
  me() {
    return request<{ admin: boolean; unlocks: string[] }>('/api/me')
  },
  adminLogin(password: string) {
    return request<{ ok: boolean }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    })
  },
  adminLogout() {
    return request<{ ok: boolean }>('/api/admin/logout', { method: 'POST' })
  },
  adminStatus() {
    return request<AdminStatus>('/api/admin/status')
  },
  adminFolders() {
    return request<{ folders: AdminFolder[]; defaultPassword: boolean }>('/api/admin/folders')
  },
  putRule(body: {
    path: string
    visible: boolean
    requirePassword: boolean
    password?: string
    inherit: boolean
  }) {
    return request<{ ok: boolean }>('/api/admin/rules', {
      method: 'PUT',
      body: JSON.stringify(body),
    })
  },
  deleteRule(path: string) {
    return request<{ ok: boolean }>(`/api/admin/rules?path=${encodeURIComponent(path)}`, {
      method: 'DELETE',
    })
  },
  rescan() {
    return request<{ ok: boolean }>('/api/admin/rescan', { method: 'POST' })
  },
}

/**
 * Original file URL. The mtime rides along as a version so a replaced file is
 * refetched instead of being served from a day-long HTTP cache.
 */
export const mediaURL = (id: number, mtime?: number) =>
  mtime ? `/api/media/${id}?v=${mtime}` : `/api/media/${id}`
export const thumbURL = (id: number, mtime: number) => `/api/thumb/${id}?v=${mtime}`
export const cacheBust = (id: number) => `/api/media/${id}`
