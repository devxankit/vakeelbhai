import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeftRight, BadgeCheck, BarChart3, Bell, Briefcase, Car, ClipboardList, Contact, FileCheck2, FileText, Headset, Receipt, Send, Tag, Inbox, IndianRupee, Landmark, CreditCard, FolderTree, History, LayoutDashboard, LogOut, Menu, Settings as SettingsIcon, UserCog, Users, X } from 'lucide-react'
import { Button, Field, Modal, Note, PasswordField, PageLoader, Wordmark, cx } from '@/components/ui'
import { IMG } from '@/lib/catalog'
import { ago, useTitle } from '@/lib/format'
import { adminApi, adminFileUrl, adminSession, ApiError, refreshAdmin } from '@/lib/api'
import { closeLive, useLive } from '@/lib/live'
import { registerAdminFCMToken, setupForegroundNotificationHandler, unregisterAdminFCMToken } from '@/services/pushNotificationService'
import { AdminCtx, useAdmin } from './context'
import { Account, AuditLogPage, Categories, Dashboard, SettingsPage, Team } from './pages'
import { AdvocateDetail, Advocates, Clients, Plans } from './people'
import { RequestDetail, Requests } from './requests'
import { CaseHistoryPage } from '../portal/CaseFileSection'
import { CaseFiles } from './caseFiles'
import { CaseTransferDetail, CaseTransfers } from './transfers'
import { Payments, Withdrawals } from './money'
import { ChallanDetail, Challans, HelpDesk, HelpDeskTicket } from './service'
import { BroadcastNotificationPage, ContentPage, GstFilingDetail, GstFilings, OffersPage, Reports } from './growth'
import { ItrFilingDetail, ItrFilings } from './itr'
import { DocumentRequirements } from './documents'

/**
 * Admin panel at /admin. Unlike the portals (still on the demo store), every screen here
 * talks to the real API. Modules are added as their backend endpoints are built.
 */

const NAV = [
  { to: '/admin', end: true, label: 'Dashboard', icon: LayoutDashboard },
  { to: '/admin/requests', label: 'Request queue', icon: Inbox },
  { to: '/admin/case-files', label: 'Case files', icon: Briefcase },
  { to: '/admin/transfers', label: 'Case transfers', icon: ArrowLeftRight },
  { to: '/admin/advocates', label: 'Advocates', icon: BadgeCheck },
  { to: '/admin/clients', label: 'Clients', icon: Contact },
  { to: '/admin/payments', label: 'Payments', icon: IndianRupee },
  { to: '/admin/withdrawals', label: 'Withdrawals', icon: Landmark },
  { to: '/admin/challans', label: 'e-Challan', icon: Car },
  { to: '/admin/support', label: 'Help desk', icon: Headset },
  { to: '/admin/gst-filings', label: 'GST filing', icon: Receipt },
  { to: '/admin/itr-filings', label: 'ITR filing', icon: FileCheck2 },
  { to: '/admin/documents', label: 'Document checklist', icon: ClipboardList },
  { to: '/admin/offers', label: 'Offers & banners', icon: Tag },
  { to: '/admin/send-notification', label: 'Send notification', icon: Send },
  { to: '/admin/reports', label: 'Reports', icon: BarChart3 },
  { to: '/admin/content', label: 'Content', icon: FileText },
  { to: '/admin/plans', label: 'Membership plans', icon: CreditCard },
  { to: '/admin/categories', label: 'Categories', icon: FolderTree },
  { to: '/admin/settings', label: 'Commission & settings', icon: SettingsIcon },
  { to: '/admin/team', label: 'Admin team', icon: Users, superOnly: true },
  { to: '/admin/audit', label: 'Audit log', icon: History },
  { to: '/admin/account', label: 'My account', icon: UserCog },
]

export default function AdminApp() {
  const [admin, setAdmin] = useState(null)
  const [checking, setChecking] = useState(true)
  useTitle('Admin')

  useEffect(() => {
    adminSession.onSignedOut(() => {
      closeLive('admin')
      setAdmin(null)
    })
    refreshAdmin()
      .then((d) => setAdmin(d.admin))
      .catch(() => setAdmin(null))
      .finally(() => setChecking(false))
  }, [])

  // Push notifications for the team: new advocates to verify, help desk tickets.
  const adminId = admin?.id
  useEffect(() => {
    if (!adminId) return
    registerAdminFCMToken().catch(() => {})
    let off = () => {}
    let gone = false
    setupForegroundNotificationHandler()
      .then((fn) => (gone ? fn() : (off = fn)))
      .catch(() => {})
    return () => {
      gone = true
      off()
    }
  }, [adminId])

  const logout = useCallback(async () => {
    await unregisterAdminFCMToken().catch(() => {})
    try {
      await adminApi('/admin/auth/logout', { method: 'POST' })
    } catch {
      /* the session may already be gone */
    }
    adminSession.clear()
    closeLive('admin')
    setAdmin(null)
  }, [])

  if (checking) return <PageLoader />
  if (!admin) return <AdminLogin onIn={setAdmin} />
  const isSuper = admin.role === 'super_admin'
  return (
    <AdminCtx.Provider value={{ admin, isSuper, setAdmin, logout }}>
      <AdminShell>
        <Routes>
          <Route index element={<Dashboard />} />
          <Route path="requests" element={<Requests />} />
          <Route path="requests/:id" element={<RequestDetail />} />
          <Route path="requests/:id/history" element={<CaseHistoryPage apiBase="/admin/requests" backTo="/admin/requests" apiCall={adminApi} fileUrlLoader={adminFileUrl} isAdmin liveScope="admin" liveEvent="queue:update" />} />
          <Route path="case-files" element={<CaseFiles />} />
          <Route path="case-files/:id" element={<RequestDetail backTo="/admin/case-files" backLabel="Case files" />} />
          <Route path="case-files/:id/history" element={<CaseHistoryPage apiBase="/admin/requests" backTo="/admin/case-files" apiCall={adminApi} fileUrlLoader={adminFileUrl} isAdmin liveScope="admin" liveEvent="queue:update" />} />
          <Route path="transfers" element={<CaseTransfers />} />
          <Route path="transfers/:id" element={<CaseTransferDetail />} />
          <Route path="advocates" element={<Advocates />} />
          <Route path="advocates/:id" element={<AdvocateDetail />} />
          <Route path="clients" element={<Clients />} />
          <Route path="plans" element={<Plans />} />
          <Route path="payments" element={<Payments />} />
          <Route path="withdrawals" element={<Withdrawals />} />
          <Route path="challans" element={<Challans />} />
          <Route path="challans/:id" element={<ChallanDetail />} />
          <Route path="support" element={<HelpDesk />} />
          <Route path="support/:id" element={<HelpDeskTicket />} />
          <Route path="gst-filings" element={<GstFilings />} />
          <Route path="gst-filings/:id" element={<GstFilingDetail />} />
          <Route path="itr-filings" element={<ItrFilings />} />
          <Route path="itr-filings/:id" element={<ItrFilingDetail />} />
          <Route path="documents" element={<DocumentRequirements />} />
          <Route path="offers" element={<OffersPage />} />
          <Route path="send-notification" element={<BroadcastNotificationPage />} />
          <Route path="reports" element={<Reports />} />
          <Route path="content" element={<ContentPage />} />
          <Route path="categories" element={<Categories />} />
          <Route path="settings" element={<SettingsPage />} />
          {isSuper ? <Route path="team" element={<Team />} /> : null}
          <Route path="audit" element={<AuditLogPage />} />
          <Route path="account" element={<Account />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </AdminShell>
    </AdminCtx.Provider>
  )
}

/* ---------------- login ---------------- */

function AdminLogin({ onIn }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const j = await adminApi('/admin/auth/login', { method: 'POST', body: { email, password } })
      adminSession.set(j.data.accessToken)
      onIn(j.data.admin)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not log in')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-page">
      <div className="hidden lg:flex flex-col justify-between bg-ink p-12 text-white">
        <Link to="/">
          <Wordmark className="h-9" />
        </Link>
        <div className="flex flex-col gap-5 max-w-md">
          <img src={IMG.emblem} alt="" className="w-28" />
          <p className="font-serif font-bold text-[34px] leading-tight">Admin panel</p>
          <p className="text-on-ink">Verify advocates, assign requests and manage payments, commission and content.</p>
        </div>
        <p className="text-[12px] text-on-ink-muted">Staff only. Every action is recorded.</p>
      </div>
      <div className="flex flex-col">
        <div className="lg:hidden bg-ink px-5 py-5">
          <Wordmark className="h-8" />
        </div>
        <div className="flex-1 flex items-center justify-center p-6">
          <form onSubmit={submit} className="w-full max-w-sm flex flex-col gap-4">
            <div>
              <h1 className="font-serif font-bold text-[30px]">Admin log in</h1>
              <p className="text-muted text-[14px] mt-1">Use the email and password your super admin gave you.</p>
            </div>
            <Field label="Email" type="email" autoComplete="username" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} />
            <PasswordField label="Password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            {error ? <Note tone="orange">{error}</Note> : null}
            <Button type="submit" size="lg" loading={busy} disabled={!email || !password}>
              Log in
            </Button>
          </form>
        </div>
      </div>
    </div>
  )
}

/* ---------------- shell ---------------- */

function adminNoticeHref(link) {
  if (!link?.kind) return null
  const id = link.id ? '/' + link.id : ''
  if (link.kind === 'request') return '/admin/requests' + id
  if (link.kind === 'advocate') return '/admin/advocates' + id
  if (link.kind === 'ticket') return '/admin/support' + id
  if (link.kind === 'gst') return '/admin/gst-filings' + id
  if (link.kind === 'itr') return '/admin/itr-filings' + id
  if (link.kind === 'transfer') return '/admin/transfers' + id
  if (link.kind === 'withdrawal') return '/admin/withdrawals'
  if (link.kind === 'challan') return '/admin/challans' + id
  return null
}

function AdminShell({ children }) {
  const { admin, isSuper, logout } = useAdmin()
  const loc = useLocation()
  const navTo = useNavigate()
  const [open, setOpen] = useState(false)
  const [bell, setBell] = useState(false)
  const [notices, setNotices] = useState([])
  const [noticeMeta, setNoticeMeta] = useState(null)
  const [unread, setUnread] = useState(0)
  const [loadingNotices, setLoadingNotices] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  const loadNotices = useCallback(async () => {
    setLoadingNotices(true)
    try {
      const r = await adminApi('/admin/notifications?limit=25&page=1')
      setNotices(r.data)
      setNoticeMeta(r.meta ?? null)
      setUnread(r.meta?.unread ?? 0)
    } catch {
      /* ignore transient notification errors */
    } finally {
      setLoadingNotices(false)
    }
  }, [])

  const loadMoreNotices = useCallback(async () => {
    if (!noticeMeta || noticeMeta.page >= noticeMeta.pages || loadingMore) return
    setLoadingMore(true)
    try {
      const r = await adminApi('/admin/notifications?limit=25&page=' + (noticeMeta.page + 1))
      setNotices((prev) => {
        const seen = new Set(prev.map((x) => x.id))
        return [...prev, ...r.data.filter((x) => !seen.has(x.id))]
      })
      setNoticeMeta(r.meta ?? null)
    } catch {
      /* ignore */
    } finally {
      setLoadingMore(false)
    }
  }, [noticeMeta, loadingMore])

  const markRead = useCallback(async () => {
    if (!unread) return
    setUnread(0)
    setNotices((prev) => prev.map((n) => ({ ...n, read: true })))
    try {
      const r = await adminApi('/admin/notifications/read', { method: 'POST', body: {} })
      setUnread(r.data?.unread ?? 0)
    } catch {
      /* ignore */
    }
  }, [unread])

  useEffect(() => {
    loadNotices()
  }, [loadNotices])

  useLive('admin', {
    'admin:notification': (n) => {
      setUnread((c) => c + 1)
      setNotices((prev) => (prev.some((x) => x.id === n.id) ? prev : [n, ...prev]))
    },
    reconnect: loadNotices,
  })

  const nav = NAV.filter((n) => !n.superOnly || isSuper)
  const path = loc.pathname.replace(/\/+$/, '') || '/admin'
  const title = nav.find((n) => (n.end ? path === n.to : path.startsWith(n.to)))?.label ?? 'Admin'
  useEffect(() => setOpen(false), [loc.pathname])
  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const side = (
    <>
      <Link to="/admin" className="px-2 mb-3 mt-1 flex items-center gap-2 shrink-0">
        <Wordmark className="h-7" />
        <span className="rounded-md bg-ink-line px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gold">Admin</span>
      </Link>
      <div className="flex-1 min-h-0 overflow-y-auto thin-scroll flex flex-col gap-0.5 -mx-1 px-1">
        {nav.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx('flex items-center gap-3 h-9 px-3 rounded-lg text-[14px] font-medium shrink-0', isActive ? 'bg-gold text-ink font-bold' : 'text-on-ink hover:bg-ink-2')}>
            <n.icon className="size-[18px] shrink-0" />
            <span className="truncate">{n.label}</span>
          </NavLink>
        ))}
      </div>
      <div className="shrink-0 border-t border-ink-line pt-3 mt-2 flex items-center gap-3 px-1">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-bold truncate">{admin.name}</p>
          <p className="text-[11px] text-on-ink-muted">{isSuper ? 'Super admin' : 'Staff'}</p>
        </div>
        <button type="button" onClick={logout} aria-label="Log out" className="grid size-9 place-items-center rounded-lg hover:bg-ink-2">
          <LogOut className="size-[18px]" />
        </button>
      </div>
    </>
  )

  return (
    <div className="min-h-screen bg-page lg:flex">
      <aside className="hidden lg:flex w-[248px] shrink-0 flex-col bg-ink text-white sticky top-0 h-screen overflow-hidden p-4">{side}</aside>
      {open ? (
        <div className="lg:hidden fixed inset-0 z-50 flex bg-ink/50" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <aside role="dialog" aria-modal="true" aria-label="Admin navigation" className="w-[260px] flex flex-col bg-ink text-white h-full overflow-hidden p-4">{side}</aside>
        </div>
      ) : null}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white border-b border-line">
          <div className="flex items-center gap-3 h-16 px-4 sm:px-6">
            <button type="button" onClick={() => setOpen(!open)} aria-label="Menu" aria-expanded={open} className="lg:hidden grid size-10 place-items-center rounded-xl border border-line">
              {open ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
            <h1 className="lg:hidden text-[18px] font-bold truncate">{title}</h1>
            <span className="hidden lg:block text-[13px] font-semibold text-muted truncate">Admin · {title}</span>
            <button
              type="button"
              onClick={() => {
                setBell(true)
                loadNotices()
                markRead()
              }}
              aria-label="Notifications"
              className="relative ml-auto grid size-10 place-items-center rounded-xl border border-line hover:bg-page">
              <Bell className="size-5" />
              {unread > 0 ? <span className="absolute top-2 right-2.5 size-2.5 rounded-full bg-gold ring-2 ring-white" /> : null}
            </button>
          </div>
        </header>
        <main className="flex-1 w-full max-w-[1120px] mx-auto p-4 sm:p-6">{children}</main>
      </div>
      <Modal open={bell} onClose={() => setBell(false)} title="Notifications">
        {loadingNotices && notices.length === 0 ? (
          <p className="text-muted text-[14px] py-6 text-center">Loading…</p>
        ) : notices.length === 0 ? (
          <p className="text-muted text-[14px] py-6 text-center">No notifications yet.</p>
        ) : (
          <>
            {notices.map((n) => {
              const href = adminNoticeHref(n.link)
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    if (href) {
                      setBell(false)
                      navTo(href)
                    }
                  }}
                  className={cx('w-full text-left flex gap-3 rounded-xl p-2 -mx-2 transition-colors', href ? 'hover:bg-page cursor-pointer' : 'cursor-default')}>
                  <span className="grid size-9 place-items-center rounded-lg bg-ink shrink-0">
                    <Bell className="size-4 text-gold" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-bold">{n.title}</p>
                    <p className="text-[13px] text-text-2">{n.body}</p>
                    <p className="text-[11px] text-muted mt-0.5">{ago(new Date(n.at).getTime())}</p>
                  </div>
                </button>
              )
            })}
            {noticeMeta && noticeMeta.page < noticeMeta.pages ? (
              <Button variant="line" size="sm" loading={loadingMore} onClick={loadMoreNotices} className="self-center mt-2">
                Load more
              </Button>
            ) : null}
          </>
        )}
      </Modal>
    </div>
  )
}

