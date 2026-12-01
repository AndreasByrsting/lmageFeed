import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { ApiError, api } from '../api'
import type { AdminFolder, AdminStatus } from '../api'
import { ArrowLeft, ChevronDown, Clock, EyeOff, FolderIcon, Key, Lock, Refresh, Spinner } from '../icons'

interface Props {
  onExit: () => void
  onRulesChanged: () => void
  notify: (message: string) => void
}

const CRON_PRESETS: { cron: string; label: string }[] = [
  { cron: '0 1 * * *', label: '每天 01:00' },
  { cron: '0 */6 * * *', label: '每 6 小时' },
  { cron: '*/30 * * * *', label: '每 30 分钟' },
  { cron: '0 3 * * 1', label: '每周一 03:00' },
]

/** Human friendly "when" label for a unix timestamp in seconds. */
function whenLabel(ts: number) {
  if (!ts) return '—'
  const d = new Date(ts * 1000)
  const mins = Math.round((ts * 1000 - Date.now()) / 60000)
  let rel = '即将执行'
  if (mins >= 60 * 24 * 2) rel = `${Math.round(mins / 1440)} 天后`
  else if (mins >= 60) rel = `${Math.round(mins / 60)} 小时后`
  else if (mins >= 1) rel = `${mins} 分钟后`
  const abs = d.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  return `${abs} · ${rel}`
}

function stampLabel(ts: number) {
  if (!ts) return '尚未触发'
  return new Date(ts * 1000).toLocaleString('zh-CN')
}

function stateLabel(state: string) {
  switch (state) {
    case 'scanning':
      return '索引中'
    case 'ready':
      return '已就绪'
    case 'error':
      return '出错'
    default:
      return '待机'
  }
}

export function Admin({ onExit, onRulesChanged, notify }: Props) {
  const [status, setStatus] = useState<AdminStatus | null>(null)
  const [folders, setFolders] = useState<AdminFolder[]>([])
  const [defaultPassword, setDefaultPassword] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [rescanning, setRescanning] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState<string | null>(null)
  // expanded parent paths in the permission tree; everything starts folded so
  // a wide library stays readable
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  // path whose rule editor is open
  const [openPath, setOpenPath] = useState<string | null>(null)
  // site-wide access password draft
  const [gateDraft, setGateDraft] = useState('')
  const [gateBusy, setGateBusy] = useState(false)
  // cron schedule draft, seeded once from the server payload
  const [cronDraft, setCronDraft] = useState('')
  const [schedOn, setSchedOn] = useState(true)
  const [schedBusy, setSchedBusy] = useState(false)
  const [schedSeeded, setSchedSeeded] = useState(false)
  // monotonically increasing id so a slow response cannot overwrite a newer one
  const schedSeq = useRef(0)

  const load = useCallback(async () => {
    try {
      const [s, f] = await Promise.all([api.adminStatus(), api.adminFolders()])
      setStatus(s)
      setFolders(f.folders)
      setDefaultPassword(f.defaultPassword)
      setError('')
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onExit()
        return
      }
      setError(err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [onExit])

  useEffect(() => {
    void load()
  }, [load])

  // Seed the cron editor once; later polls must not clobber unsaved typing.
  useEffect(() => {
    if (!status || schedSeeded) return
    setCronDraft(status.schedule.cron)
    setSchedOn(status.schedule.enabled)
    setSchedSeeded(true)
  }, [status, schedSeeded])

  const tree = useMemo(() => {
    const parentOf = (p: string) => {
      const i = p.lastIndexOf('/')
      return i < 0 ? '' : p.slice(0, i)
    }
    const kids = new Set<string>()
    for (const f of folders) {
      const parent = parentOf(f.path)
      if (parent) kids.add(parent)
    }
    const hidden = new Set<string>()
    for (const f of folders) {
      let p = parentOf(f.path)
      while (p) {
        if (!expanded.has(p)) {
          hidden.add(f.path)
          break
        }
        p = parentOf(p)
      }
    }
    return { kids, hidden }
  }, [folders, expanded])

  const toggleExpand = (path: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })

  useEffect(() => {
    if (status?.index.state !== 'scanning') return
    const t = window.setInterval(async () => {
      try {
        const s = await api.adminStatus()
        setStatus(s)
        if (s.index.state !== 'scanning') void load()
      } catch {
        /* ignore */
      }
    }, 1500)
    return () => window.clearInterval(t)
  }, [status?.index.state, load])

  const patch = async (node: AdminFolder, next: Partial<AdminFolder>) => {
    setSaving(node.path)
    try {
      await api.putRule({
        path: node.path,
        visible: next.visible ?? node.visible,
        requirePassword: next.requirePassword ?? node.requirePassword,
        inherit: next.inherit ?? node.inherit,
      })
      await load()
      onRulesChanged()
    } catch (err) {
      notify(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(null)
    }
  }

  const savePassword = async (node: AdminFolder) => {
    if (!draft.trim()) {
      notify('密码不能为空')
      return
    }
    setSaving(node.path)
    try {
      await api.putRule({
        path: node.path,
        visible: node.visible,
        requirePassword: true,
        password: draft,
        inherit: node.inherit,
      })
      setEditing(null)
      setDraft('')
      await load()
      onRulesChanged()
      notify('路径密码已更新')
    } catch (err) {
      notify(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(null)
    }
  }

  const togglePassword = (node: AdminFolder) => {
    if (node.requirePassword) {
      void patch(node, { requirePassword: false })
      return
    }
    setEditing(node.path)
    setDraft('')
  }

  // Setting or replacing the site password never asks for the old one: the
  // admin session is proof enough, and a change revokes every visitor pass.
  const saveGate = async () => {
    if (!gateDraft.trim()) {
      notify('请输入新的访问密码')
      return
    }
    if ([...gateDraft].length < 4) {
      notify('访问密码至少 4 位')
      return
    }
    setGateBusy(true)
    try {
      await api.adminSetGate(gateDraft)
      const had = status?.gate.enabled ?? false
      setGateDraft('')
      await load()
      notify(had ? '访问密码已更新，访客需要重新输入' : '访问密码已开启')
    } catch (err) {
      notify(err instanceof Error ? err.message : '保存失败')
    } finally {
      setGateBusy(false)
    }
  }

  const clearGate = async () => {
    setGateBusy(true)
    try {
      await api.adminClearGate()
      await load()
      notify('访问密码已关闭，站点恢复公开访问')
    } catch (err) {
      notify(err instanceof Error ? err.message : '操作失败')
    } finally {
      setGateBusy(false)
    }
  }

  // Saving the cron policy never asks for an old value: the admin session is
  // proof enough. The switch saves immediately, the input saves on Enter, and
  // presets pass their expression explicitly because state updates are async.
  const saveSchedule = async (enabled: boolean = schedOn, override?: string) => {
    const cron = (override ?? cronDraft).trim()
    if (!cron) {
      notify('请输入 cron 表达式')
      return
    }
    const seq = ++schedSeq.current
    setSchedBusy(true)
    try {
      const next = await api.setSchedule(cron, enabled)
      // A newer click already won the race; drop this stale response.
      if (seq !== schedSeq.current) return
      setCronDraft(next.cron)
      setSchedOn(next.enabled)
      setStatus((prev) => (prev ? { ...prev, schedule: next } : prev))
      notify(
        next.enabled
          ? next.nextRun
            ? `定时扫描已保存 · 下次 ${whenLabel(next.nextRun)}`
            : '定时扫描已保存'
          : '定时扫描已关闭',
      )
    } catch (err) {
      notify(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSchedBusy(false)
    }
  }

  const rescan = async () => {
    setRescanning(true)
    try {
      await api.rescan()
      notify('已开始重新扫描')
      window.setTimeout(() => void load(), 600)
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) notify('索引正在进行中')
      else notify(err instanceof Error ? err.message : '无法启动扫描')
    } finally {
      setRescanning(false)
    }
  }

  const idx = status?.index
  const sched = status?.schedule
  // A pass with no denominator yet (first scan, or a mount that answered with
  // nothing) gets a running count plus an indeterminate bar instead of "0 / 0".
  const scanning = idx?.state === 'scanning'
  const known = !!idx && idx.total > idx.scanned
  const percent = idx && idx.total > 0 ? Math.min(100, Math.round((idx.scanned / idx.total) * 100)) : 0
  const scanLine = !idx
    ? '等待扫描'
    : scanning
      ? known
        ? `已扫描 ${idx.scanned} / ${idx.total}`
        : idx.scanned > 0
          ? `正在清点 · 已处理 ${idx.scanned} 个`
          : '正在清点媒体目录…'
      : idx.state === 'ready'
        ? `上次扫描完成 · ${new Date((idx.finishedAt || 0) * 1000).toLocaleString()}`
        : idx.message || '等待扫描'
  const stalled = scanning && (idx?.idle ?? 0) >= 45

  return (
    <div className="admin">
      <div className="admin-inner">
        <div className="admin-head">
          <button className="back" onClick={onExit}>
            <ArrowLeft size={15} />
            返回影像流
          </button>
          <h2>控制台</h2>
          <span className="tag">admin</span>
          <button
            className="icon-btn"
            style={{ marginLeft: 'auto' }}
            onClick={() => void load()}
            title="刷新"
          >
            <Refresh size={16} />
          </button>
        </div>

        {defaultPassword && (
          <div className="warn-banner">
            <Key size={16} style={{ marginTop: 2, flex: '0 0 auto', color: 'var(--accent)' }} />
            <div>
              管理员密码仍是默认值 <b>123456</b>。请通过环境变量 <b>ADMIN_PASSWORD</b> 修改，容器重启后该提示即消失。
            </div>
          </div>
        )}

        {error && <div className="warn-banner">{error}</div>}

        <div className="card">
          <div className="card-head">
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <h3>索引状态</h3>
                <span className="state-pill">
                  <span className={`state-dot is-${idx?.state ?? 'idle'}`} />
                  {stateLabel(idx?.state ?? 'idle')}
                </span>
              </div>
              <div className="sub">
                {scanLine}
                {stalled && <span className="index-idle"> · {idx?.idle}s 没有进展</span>}
              </div>
            </div>
            <button
              className="mini-btn is-accent"
              onClick={rescan}
              disabled={rescanning || idx?.state === 'scanning'}
            >
              {rescanning || idx?.state === 'scanning' ? <Spinner size={13} /> : <Refresh size={13} />}
              <span style={{ marginLeft: 6 }}>重新扫描</span>
            </button>
          </div>

          {scanning && (
            <>
              <div className={`progress${known ? '' : ' is-indeterminate'}`}>
                <i style={known ? { width: `${percent}%` } : undefined} />
              </div>
              <div style={{ fontSize: 11, color: 'var(--faint)' }}>
                {known ? `${percent}% · ` : ''}新增 {idx.added} · 更新 {idx.updated} · 移除{' '}
                {idx.removed}
              </div>
            </>
          )}

          <div className="stats-grid" style={{ marginTop: 14 }}>
            <div className="stat">
              <div className="k">Media</div>
              <div className="v">
                {status?.stats.media ?? '—'}
                <small>项</small>
              </div>
            </div>
            <div className="stat">
              <div className="k">Folders</div>
              <div className="v">{status?.stats.folders ?? '—'}</div>
            </div>
            <div className="stat">
              <div className="k">Favorites</div>
              <div className="v">{status?.stats.favorites ?? '—'}</div>
            </div>
            <div className="stat">
              <div className="k">Missing</div>
              <div className="v">{status?.stats.deleted ?? '—'}</div>
            </div>
          </div>

          {idx && (idx.added > 0 || idx.updated > 0 || idx.removed > 0 || idx.errors > 0) && idx.state !== 'scanning' && (
            <div style={{ marginTop: 12, fontSize: 11.5, color: 'var(--muted)' }}>
              最近一次扫描：新增 {idx.added} · 更新 {idx.updated} · 标记移除 {idx.removed}
              {idx.errors > 0 ? ` · 错误 ${idx.errors}` : ''}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <h3>定时扫描</h3>
                <span className="state-pill">
                  <span
                    className={`state-dot${
                      sched && sched.enabled && sched.valid ? ' is-ready' : ''
                    }`}
                  />
                  {!sched ? '—' : !sched.enabled ? '已关闭' : sched.valid ? '已启用' : '表达式有误'}
                </span>
              </div>
              <div className="sub">
                按 cron 表达式自动重扫媒体目录 · 五段：<code>分 时 日 月 周</code>
              </div>
            </div>
            <label className="switch sched-switch">
              <input
                type="checkbox"
                checked={schedOn}
                disabled={schedBusy || !sched}
                onChange={(e) => void saveSchedule(e.target.checked)}
              />
              启用
            </label>
          </div>

          <div className="gate-form">
            <input
              className="cron-input"
              value={cronDraft}
              spellCheck={false}
              autoComplete="off"
              placeholder="0 1 * * *"
              onChange={(e) => setCronDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void saveSchedule()
              }}
            />
            <button className="mini-btn is-accent" onClick={() => void saveSchedule()} disabled={schedBusy}>
              {schedBusy ? <Spinner size={13} /> : '保存'}
            </button>
            <button className="mini-btn" onClick={() => void rescan()} disabled={rescanning || idx?.state === 'scanning'}>
              <Refresh size={13} />
              <span style={{ marginLeft: 6 }}>立即扫描</span>
            </button>
          </div>

          <div className="cron-presets">
            {CRON_PRESETS.map((p) => (
              <button
                key={p.cron}
                className={`cron-chip${cronDraft.trim() === p.cron ? ' is-on' : ''}`}
                title={p.cron}
                onClick={() => {
                  setCronDraft(p.cron)
                  void saveSchedule(schedOn, p.cron)
                }}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="gate-hint">
            {sched && !sched.valid ? (
              <span className="cron-error">表达式无法解析：{sched.error || '请检查字段'}</span>
            ) : (
              <span>
                {sched?.enabled
                  ? `下次执行 ${whenLabel(sched.nextRun)}`
                  : '定时扫描已关闭，只能手动重新扫描'}
              </span>
            )}
            <span>
              上次触发 {stampLabel(sched?.lastRun ?? 0)}
              {sched?.running ? ' · 扫描进行中' : ''}
            </span>
            <span>改完立即生效，无需重启容器 · 时间以容器时区为准</span>
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <h3>访问密码</h3>
                <span className="state-pill">
                  <span className={`state-dot${status?.gate.enabled ? ' is-ready' : ''}`} />
                  {status?.gate.enabled ? '已开启' : '未开启'}
                </span>
              </div>
              <div className="sub">
                开启后访客必须先输入访问密码才能浏览 · 随时可改，无需旧密码
              </div>
            </div>
          </div>

          <div className="gate-form">
            <input
              type="password"
              value={gateDraft}
              autoComplete="new-password"
              placeholder={status?.gate.enabled ? '输入新的访问密码' : '设置访问密码（至少 4 位）'}
              onChange={(e) => setGateDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void saveGate()
              }}
            />
            <button className="mini-btn is-accent" onClick={() => void saveGate()} disabled={gateBusy}>
              {gateBusy ? <Spinner size={13} /> : status?.gate.enabled ? '更新密码' : '开启保护'}
            </button>
            {status?.gate.enabled && (
              <button className="mini-btn" onClick={() => void clearGate()} disabled={gateBusy}>
                关闭保护
              </button>
            )}
          </div>

          <div className="gate-hint">
            <span>
              {status?.gate.enabled
                ? `全站访问已加密 · 更新于 ${new Date((status.gate.updatedAt || 0) * 1000).toLocaleString('zh-CN', {
                    month: 'numeric',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`
                : '站点当前公开访问，任何拿到地址的人都能浏览影像'}
            </span>
            {status?.gate.enabled && <span>忘记密码时，仍可用 ADMIN_PASSWORD 登录后台重置</span>}
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <div>
              <h3>路径权限</h3>
              <div className="sub">
                <span className="legend-row">
                  <span className="legend">
                    <Lock size={11} /> 需要密码
                  </span>
                  <span className="legend">
                    <EyeOff size={11} /> 已隐藏
                  </span>
                  <span className="legend">
                    <FolderIcon size={11} /> 公开
                  </span>
                </span>
                <span>默认收起子路径 · 点击目录展开规则 · 共 {folders.length} 个目录</span>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="admin-empty">
              <Spinner size={18} />
            </div>
          ) : folders.length === 0 ? (
            <div className="admin-empty">还没有索引到目录</div>
          ) : (
            <div className="rule-list">
              {folders.filter((f) => !tree.hidden.has(f.path)).map((f) => {
                const hasKids = tree.kids.has(f.path)
                const childOpen = expanded.has(f.path)
                const open = openPath === f.path
                return (
                  <div key={f.path || '/'} className="rule-node">
                    <div
                      className={`rule-row${f.effectiveHidden ? ' is-hidden-rule' : ''}${
                        open ? ' is-open' : ''
                      }`}
                    >
                      {hasKids ? (
                        <button
                          className={`tree-tog${childOpen ? '' : ' is-closed'}`}
                          aria-label={childOpen ? '收起子目录' : '展开子目录'}
                          aria-expanded={childOpen}
                          onClick={() => toggleExpand(f.path)}
                        >
                          <ChevronDown size={13} />
                        </button>
                      ) : (
                        <span className="tree-tog is-empty" />
                      )}
                      <button
                        className="rule-main"
                        aria-expanded={open}
                        onClick={() => setOpenPath(open ? null : f.path)}
                      >
                        <span className="indent" style={{ '--depth': f.depth } as CSSProperties} />
                        <span
                          className={`rule-ico${f.locked ? ' is-lock' : ''}${
                            f.effectiveHidden && !f.locked ? ' is-off' : ''
                          }`}
                        >
                          {f.locked ? (
                            <Lock size={15} />
                          ) : f.effectiveHidden ? (
                            <EyeOff size={15} />
                          ) : (
                            <FolderIcon size={15} />
                          )}
                        </span>
                        <span className="nm">{f.name || '根目录'}</span>
                        <span className="r-tags">
                          {f.effectiveHidden && <span className="r-tag is-off">隐藏</span>}
                          {f.requirePassword ? (
                            <span className="r-tag is-lock">加密</span>
                          ) : (
                            f.locked && <span className="r-tag is-lock">继承加密</span>
                          )}
                          {!f.inherit && <span className="r-tag">独立</span>}
                        </span>
                        <span className="cnt">{f.count}</span>
                        {saving === f.path && <Spinner size={12} />}
                        <ChevronDown size={13} className={`r-caret${open ? ' is-open' : ''}`} />
                      </button>
                    </div>

                    {open && (
                      <div className="rule-detail">
                        <div className="rule-path">
                          <code>/{f.path}</code>
                          <span>
                            {f.inherit ? '规则向下继承子目录' : '规则只作用于当前目录'}
                          </span>
                        </div>

                        <div className="rule-controls">
                          <label className="switch">
                            <input
                              type="checkbox"
                              checked={f.visible}
                              onChange={() => void patch(f, { visible: !f.visible })}
                            />
                            可见
                          </label>
                          <label className="switch">
                            <input
                              type="checkbox"
                              checked={f.requirePassword}
                              onChange={() => togglePassword(f)}
                            />
                            密码
                          </label>
                          <label className="switch">
                            <input
                              type="checkbox"
                              checked={f.inherit}
                              onChange={() => void patch(f, { inherit: !f.inherit })}
                            />
                            继承
                          </label>

                          {editing === f.path ? (
                            <div className="pw-inline">
                              <input
                                autoFocus
                                type="password"
                                value={draft}
                                placeholder="设置路径密码"
                                onChange={(e) => setDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void savePassword(f)
                                  if (e.key === 'Escape') setEditing(null)
                                }}
                              />
                              <button
                                className="mini-btn is-accent"
                                onClick={() => void savePassword(f)}
                              >
                                保存
                              </button>
                              <button className="mini-btn" onClick={() => setEditing(null)}>
                                取消
                              </button>
                            </div>
                          ) : (
                            f.requirePassword && (
                              <button
                                className="mini-btn"
                                onClick={() => {
                                  setEditing(f.path)
                                  setDraft('')
                                }}
                              >
                                {f.hasPassword ? '重设密码' : '设置密码'}
                              </button>
                            )
                          )}
                        </div>

                        <div className="rule-hint">
                          {f.effectiveHidden ? '访客看不到该目录' : '访客可以看到该目录'}
                          {f.locked ? ' · 访问需要输入密码' : ''}
                          {f.ruleExists ? '' : ' · 尚未单独设置规则'}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <div>
              <h3>运行环境</h3>
              <div className="sub">只读挂载媒体目录，写入全部落在数据卷</div>
            </div>
          </div>
          <div className="paths">
            <div>
              媒体根 <code>{status?.mediaRoot ?? '—'}</code>（只读）
            </div>
            <div>
              数据目录 <code>{status?.dataDir ?? '—'}</code>（SQLite / 会话 / 缩略图）
            </div>
            <div>
              预加载 <code>{status?.preloadCount ?? '—'}</code> 张
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
