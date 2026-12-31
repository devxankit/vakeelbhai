import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, Briefcase, Car, Check, ChevronRight, Clock, FileCheck, FileCheck2, FileText, IdCard, Landmark, LayoutDashboard, LogOut, MessageCircle, RefreshCw, ShieldCheck, Tag, User, Wallet, Headset, X } from 'lucide-react'
import { BillRow, Button, Card, CASE_STATUS, Chip, EmptyState, Field, GlowArt, Modal, Note, PageLoader, Pill, SectionTitle, Stat, Timeline, cx, useToast } from '@/components/ui'
import SecureImage from '@/components/SecureImage'
import { categoryOf, DECLINE_REASONS, IMG } from '@/lib/catalog'
import { errText, userApi, userFileUrl } from '@/lib/api'
import { useLive } from '@/lib/live'
import { advocatePayout, inr } from '@/lib/money'
import { ago, dateShort } from '@/lib/format'
import { PageHead, PortalShell } from './common'
import LiveChat from './LiveChat'
import { Challan, ChallanOrder, HelpDesk, NewTicket, Ticket } from './services'
import { ItrFilingDetailPage, ItrFilingPage } from './itr'
import { Invoices, OffersPage } from './growth'
import { Plans } from './AdvocatePortal'
import { CASE_STAGES, CaseFileSection, CaseHistoryPage, EditMetaDrawer, useCaseFileData } from './CaseFileSection'
import { CaseTransfersPage } from './CaseTransfersPage'

/**
 * Advocate area after verification + active membership. SAME FLOW AS THE APP
 * (mobile-app/src/screens/advocate.tsx): tabs Dashboard · Cases · Wallet · Profile,
 * case detail (accept / decline with a reason), send quote, chat, membership card.
 * Wallet, earnings and "mark work as done" arrive with the payments module.
 */

const NAV = [
  { to: '/advocate', end: true, label: 'Dashboard', icon: LayoutDashboard, mobile: true },
  { to: '/advocate/cases', label: 'Cases', icon: Briefcase, mobile: true },
  { to: '/advocate/transfers', label: 'Case transfer', icon: RefreshCw },
  { to: '/advocate/challan', label: 'e-Challan', icon: Car },
  { to: '/advocate/itr', label: 'ITR filing', icon: FileCheck2 },
  { to: '/advocate/wallet', label: 'Wallet', icon: Wallet, mobile: true },
  { to: '/advocate/help', label: 'Help desk', icon: Headset },
  { to: '/advocate/profile', label: 'Profile', icon: User, mobile: true },
]

const catOf = (meta, key) => ({ ...categoryOf(key), ...meta?.categories.find((c) => c.key === key) })
const ACTIVE = ['accepted', 'quoted', 'paid', 'done', 'disputed']
const STATUS = { ...CASE_STATUS, new: { label: 'New request', tone: 'gold' }, declined: { label: 'Declined', tone: 'neutral' } }

/** Commission for a category: its own rate if the admin set one, else the global rate. */
const ratesFor = (meta, category) => ({ commission: meta.categories.find((c) => c.key === category)?.commission ?? meta.rates.commission, gst: meta.rates.gst })
const pct = (f) => Math.round(f * 10000) / 100 + '%'

const EXTRA_NAV = [
  { to: '/advocate/membership', label: 'Membership card', icon: IdCard },
  { to: '/advocate/offers', label: 'Offers', icon: Tag },
  { to: '/advocate/invoices', label: 'My invoices', icon: FileText },
]

export default function AdvocateArea({ me, meta, onLogout, onDeleteAccount, onRefresh }) {
  const loc = useLocation()
  const nav = useNavigate()
  const title =
    loc.pathname.startsWith('/advocate/offers')
      ? 'Offers'
      : loc.pathname.startsWith('/advocate/invoices')
        ? 'My invoices'
        : loc.pathname.startsWith('/advocate/membership')
          ? 'Membership card'
          : NAV.find((n) => (n.end ? loc.pathname === n.to : loc.pathname.startsWith(n.to)))?.label ?? 'Advocate'
  const hasCasePerm = !!me.membership?.active && me.membership?.features?.receiveClientCases !== false
  const canSeeCases = hasCasePerm || !!me.hasCommittedCases
  const cases = useCases(canSeeCases)
  const user = { name: 'Adv. ' + me.user.name, photo: null, photoPath: me.hasPhoto ? '/advocate/photo' : null }
  return (
    <PortalShell nav={NAV} extraNav={EXTRA_NAV} user={user} userId={me.user.id} title={title} roleLabel="Verified advocate" onLogout={onLogout}>
      <Routes>
        <Route index element={<Dashboard me={me} meta={meta} cases={cases} />} />
        <Route path="cases" element={<Cases me={me} meta={meta} cases={cases} />} />
        <Route path="cases/:id" element={<CaseDetail me={me} meta={meta} onChanged={cases.reload} />} />
        <Route path="cases/:id/history" element={<CaseHistoryPage apiBase="/advocate/cases" backTo="/advocate/cases" fileUrlLoader={userFileUrl} />} />
        <Route path="cases/:id/quote" element={<SendQuote me={me} meta={meta} onChanged={cases.reload} />} />
        <Route path="transfers" element={<CaseTransfersPage role="advocate" meta={meta} me={me} />} />
        <Route path="challan" element={<Challan meta={meta} apiBase="/advocate" base="/advocate/challan" />} />
        <Route path="challan/orders/:id" element={<ChallanOrder apiBase="/advocate" base="/advocate/challan" helpBase="/advocate/help" />} />
        <Route path="itr" element={<ItrFilingPage meta={meta} acct={me} apiBase="/advocate" base="/advocate/itr" />} />
        <Route path="itr/:id" element={<ItrFilingDetailPage meta={meta} apiBase="/advocate" base="/advocate/itr" helpBase="/advocate/help" />} />
        <Route path="membership" element={<MembershipCardPage me={me} />} />
        <Route path="wallet" element={<WalletPage />} />
        <Route path="wallet/withdraw" element={<Withdraw meta={meta} />} />
        <Route path="wallet/bank" element={<Bank me={me} />} />
        <Route path="membership/plans" element={<Plans me={me} meta={meta} renew onBack={() => (window.history.length > 1 ? nav(-1) : nav('/advocate/membership'))} onPaid={onRefresh} />} />
        <Route path="offers" element={<OffersPage meta={meta} apiBase="/advocate" />} />
        <Route path="invoices" element={<Invoices back="/advocate/profile" />} />
        <Route path="profile" element={<Profile me={me} meta={meta} onLogout={onLogout} onDeleteAccount={onDeleteAccount} />} />
        <Route path="help" element={<HelpDesk base="/advocate/help" wa={meta.supportWhatsApp} />} />
        <Route path="help/new" element={<NewTicket base="/advocate/help" role="advocate" />} />
        <Route path="help/:id" element={<Ticket base="/advocate/help" />} />
        <Route path="*" element={<Navigate to="/advocate" replace />} />
      </Routes>
    </PortalShell>
  )
}

/** All my cases, refreshed live when the admin assigns one or a case changes. */
function useCases(enabled = true) {
  const [list, setList] = useState(null)
  const [stats, setStats] = useState(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const reload = useCallback(async () => {
    if (!enabled) {
      setList([])
      setStats(null)
      setError('')
      return
    }
    try {
      const r = await userApi('/advocate/cases?tab=all&limit=50&page=1')
      setList(r.data)
      setStats(r.meta ?? null)
      setError('')
    } catch (e) {
      setError(errText(e))
    }
  }, [enabled])
  const loadMore = useCallback(async () => {
    if (!enabled || !stats || stats.page >= stats.pages || loadingMore) return
    setLoadingMore(true)
    try {
      const r = await userApi('/advocate/cases?tab=all&limit=50&page=' + (stats.page + 1))
      setList((prev) => {
        const cur = prev ?? []
        const seen = new Set(cur.map((x) => x.id))
        return [...cur, ...r.data.filter((x) => !seen.has(x.id))]
      })
      setStats(r.meta ?? null)
    } catch {
      /* keep existing items */
    } finally {
      setLoadingMore(false)
    }
  }, [enabled, stats, loadingMore])
  useEffect(() => {
    reload()
  }, [reload])
  useLive('user', { 'case:new': reload, 'request:update': reload, reconnect: reload })
  const groups = useMemo(() => {
    const l = list ?? []
    return { new: l.filter((c) => c.status === 'new'), active: l.filter((c) => ACTIVE.includes(c.status)), done: l.filter((c) => ['completed', 'declined', 'refunded'].includes(c.status)) }
  }, [list])
  return { list, groups, stats, loadingMore, loadMore, error, reload }
}

function ClientAvatar({ size = 38 }) {
  return (
    <span className="grid place-items-center rounded-full bg-surface-2 shrink-0" style={{ width: size, height: size }}>
      <User className="text-[#4A4740]" style={{ width: size * 0.47, height: size * 0.47 }} />
    </span>
  )
}

function CaseRow({ c, meta }) {
  const st = STATUS[c.status] ?? STATUS.new
  return (
    <Link to={'/advocate/cases/' + c.id} className="flex items-center gap-3 py-3 border-t border-line-soft first:border-0">
      <ClientAvatar />
      <span className="flex-1 min-w-0">
        <span className="block text-[14px] font-semibold truncate">
          {c.clientName} · {catOf(meta, c.category).short}
        </span>
        <span className="block text-[12px] font-medium text-muted truncate">
          {c.title} · {c.id}
        </span>
      </span>
      <Pill tone={st.tone} dot={false}>
        {st.label}
      </Pill>
    </Link>
  )
}

const greeting = () => {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

/* ---------------- dashboard (app: AdvDashboard) ---------------- */

function Dashboard({ me, meta, cases }) {
  const nav = useNavigate()
  const toast = useToast()
  const { w } = useAdvWallet()
  const [accepting, setAccepting] = useState(null)
  const m = me.membership
  const { groups, stats } = cases
  const rated = (cases.list ?? []).filter((c) => c.rating)
  const avgRating = stats?.rating ?? (rated.length ? Number((rated.reduce((s, c) => s + c.rating, 0) / rated.length).toFixed(1)) : null)
  const ratedCount = stats?.ratedCount ?? rated.length
  const accept = async (id) => {
    setAccepting(id)
    try {
      await userApi('/advocate/cases/' + id + '/accept', { method: 'POST' })
      cases.reload()
      nav('/advocate/cases/' + id)
    } catch (e) {
      toast(errText(e), 'red')
      setAccepting(null)
    }
  }
  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl bg-ink p-5 flex flex-col gap-4">
        <div className="flex items-center gap-3">
          {me.hasPhoto ? <SecureImage load={userFileUrl} path="/advocate/photo" alt="" className="size-11 rounded-full object-cover ring-2 ring-gold" /> : <ClientAvatar size={44} />}
          <div className="flex-1 min-w-0">
            <p className="text-[12px] font-medium text-on-ink-muted">{greeting()}</p>
            <p className="text-[17px] font-bold text-white truncate">Adv. {me.user.name}</p>
          </div>
        </div>
        <Link to="/advocate/membership" className="flex items-center gap-3 rounded-xl border border-ink-line bg-ink-2 p-2.5">
          <img src={IMG.emblem} alt="" className="size-[26px]" />
          <span className="flex-1">
            <span className="block text-[13px] font-bold text-gold">
              {m ? `${m.planName} member · ${m.memberId}` : 'Membership'}
            </span>
            <span className="block text-[12px] font-medium text-on-ink-muted">
              {m?.active
                ? `Active till ${dateShort(new Date(m.endAt).getTime())}${m.durationLabel ? ' · ' + m.durationLabel : ''} · View card`
                : m?.revoked
                  ? 'Membership revoked · View details'
                  : m
                    ? `Expired ${dateShort(new Date(m.endAt).getTime())} · Renew now`
                    : 'Choose a plan'}
            </span>
          </span>
          <ChevronRight className="size-[18px] text-on-ink-muted" />
        </Link>
      </div>

      {!m?.active ? (
        <Note tone="orange">
          {m?.revoked ? 'Your membership was revoked.' : 'Your membership has expired.'} You can still view and complete your existing active cases below, or{' '}
          <Link to="/advocate/membership/plans" className="underline font-bold">
            renew your plan
          </Link>{' '}
          to accept new requests.
        </Note>
      ) : m.features && (!m.features.listedInExplore || !m.features.receiveClientCases) ? (
        <Note tone="gold">
          Active plan permissions: Explore directory ({m.features.listedInExplore ? 'Included' : 'Not included'}) · Client cases ({m.features.receiveClientCases ? 'Included' : 'Not included'}).{' '}
          <Link to="/advocate/membership/plans" className="underline font-bold">
            Upgrade plan
          </Link>
        </Note>
      ) : null}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <Stat label="Wallet balance" value={w ? inr(w.balance) : '—'} sub={w?.hold ? inr(w.hold) + ' on hold' : undefined} onClick={() => nav('/advocate/wallet')} />
        <Stat label="Earned this month" value={w ? inr(w.month.earned) : '—'} sub={w ? w.month.cases + ' completed case' + (w.month.cases === 1 ? '' : 's') : undefined} />
        <Stat label="Active cases" value={String(stats?.counts?.active ?? groups.active.length)} onClick={() => nav('/advocate/cases')} />
        <Stat label="Rating" value={avgRating ? avgRating + ' ★' : '—'} sub={ratedCount ? 'From ' + ratedCount + ' rating' + (ratedCount === 1 ? '' : 's') : 'After your first completed case'} />
      </div>

      <section className="flex flex-col gap-2.5">
        <SectionTitle title={'New requests · ' + groups.new.length} action="All cases" onAction={() => nav('/advocate/cases')} />
        {!m?.active || m.features?.receiveClientCases === false ? (
          <Card className="p-4 flex flex-col items-start gap-2.5">
            <p className="font-bold text-[14px]">
              {!m?.active ? 'Renew your membership to accept new requests' : `Client cases are not included in your ${m.planName} plan`}
            </p>
            <p className="text-[13px] text-muted">
              {!m?.active ? 'Your existing active cases remain accessible below.' : 'Upgrade to a plan with Client Cases enabled to receive requests and quote fees.'}
            </p>
            <Button size="sm" variant="line" onClick={() => nav('/advocate/membership/plans')}>
              {!m?.active ? 'Renew plan' : 'View plans'}
            </Button>
          </Card>
        ) : groups.new.length === 0 ? (
          <Card className="p-4 text-[13px] text-muted">No new requests right now. Our team assigns requests that match your practice areas and district.</Card>
        ) : (
          groups.new.map((c) => {
            const cat = catOf(meta, c.category)
            return (
              <Card key={c.id} className="p-4 border-[1.5px] border-ink flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold" style={{ background: cat.tone.bg, color: cat.tone.fg }}>
                    {cat.short}
                  </span>
                  <span className="text-[12px] font-medium text-muted">
                    {c.id} · assigned by admin {c.assignedAt ? ago(new Date(c.assignedAt).getTime()) : ''}
                  </span>
                </div>
                <p className="text-[15px] font-bold">{c.title}</p>
                <p className="text-[13px] text-text-2 leading-relaxed">
                  "{c.issue}" · {c.district} · {c.lang}
                </p>
                <div className="flex gap-2">
                  <Button size="sm" className="flex-1" loading={accepting === c.id} disabled={!!accepting} onClick={() => accept(c.id)}>
                    Accept
                  </Button>
                  <Button size="sm" variant="line" onClick={() => nav('/advocate/cases/' + c.id)}>
                    View
                  </Button>
                </div>
              </Card>
            )
          })
        )}
      </section>

      <Card className="px-4 py-1">
        <div className="pt-3 pb-2">
          <SectionTitle title="Active cases" action={groups.active.length ? 'See all' : undefined} onAction={() => nav('/advocate/cases')} />
        </div>
        {groups.active.length === 0 ? <p className="text-[13px] text-muted pb-3">Cases you accept appear here.</p> : groups.active.slice(0, 4).map((c) => <CaseRow key={c.id} c={c} meta={meta} />)}
      </Card>

      <Card className="p-4 flex flex-col gap-2">
        <p className="text-[15px] font-bold">This month's earnings</p>
        <BillRow label={'Credited from ' + (w?.month.cases ?? 0) + ' completed case' + (w?.month.cases === 1 ? '' : 's')} value={inr(w?.month.earned ?? 0)} strong />
        <p className="text-[13px] text-muted">
          After platform commission ({pct(meta.rates.commission)}) and GST on the commission ({pct(meta.rates.gst)}). Open a wallet entry to see the breakup for that case.
        </p>
      </Card>

      <div className="grid sm:grid-cols-2 gap-3">
        <Link to="/advocate/challan" className="relative h-[128px] rounded-2xl overflow-hidden bg-ink text-white p-5 pr-[118px] flex flex-col justify-center gap-1.5">
          <GlowArt k="challan" className="absolute right-3 top-1/2 -translate-y-1/2 h-[72%] aspect-square" />
          <span className="relative font-bold text-[16px]">Check and pay e-Challan</span>
          <span className="relative text-[12px] text-on-ink">Add your vehicle. We pay the department for you.</span>
          <span className="relative text-[12px] font-bold text-gold">Pay now ›</span>
        </Link>
        <Link to="/advocate/itr" className="relative h-[128px] rounded-2xl overflow-hidden bg-surface-2 border border-line text-ink p-5 flex flex-col justify-center gap-1.5 hover:border-ink transition">
          <FileCheck2 className="size-6 text-gold-text mb-0.5" />
          <span className="font-bold text-[16px]">ITR filing</span>
          <span className="text-[12px] text-muted">File your Income Tax Return with our CA team and track it here.</span>
          <span className="text-[12px] font-bold text-gold-text">File ITR ›</span>
        </Link>
      </div>
    </div>
  )
}

/* ---------------- cases (app: AdvCases) ---------------- */

function Cases({ me, meta, cases }) {
  const hasCasePerm = !!me.membership?.active && me.membership?.features?.receiveClientCases !== false
  const canSeeCases = hasCasePerm || !!me.hasCommittedCases
  const [sp, setSp] = useSearchParams()
  const rawTab = sp.get('tab')
  const tab = rawTab === 'new' || rawTab === 'active' || rawTab === 'done' ? rawTab : 'active'
  const setTab = (next) => setSp(next === 'active' ? {} : { tab: next }, { replace: true })
  const [rows, setRows] = useState(null)
  const [tabMeta, setTabMeta] = useState(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const apiTab = tab === 'done' ? 'completed' : tab
  const pagesRef = useRef(1)
  const seqRef = useRef(0)

  const reload = useCallback(async () => {
    const seq = ++seqRef.current
    if (!canSeeCases || (tab === 'new' && !hasCasePerm)) {
      setRows([])
      setTabMeta(null)
      setError('')
      return
    }
    const fetchLimit = Math.min(100, pagesRef.current * 25)
    pagesRef.current = Math.max(1, Math.ceil(fetchLimit / 25))
    try {
      const r = await userApi('/advocate/cases?tab=' + apiTab + '&limit=' + fetchLimit + '&page=1')
      if (seq !== seqRef.current) return
      setRows(r.data)
      setTabMeta(r.meta ?? null)
      setError('')
    } catch (e) {
      if (seq !== seqRef.current) return
      setError(errText(e))
    }
  }, [apiTab, canSeeCases, hasCasePerm, tab])

  const loadMore = useCallback(async () => {
    if (!tabMeta || tabMeta.page >= tabMeta.pages || loadingMore) return
    const seq = seqRef.current
    setLoadingMore(true)
    const nextPage = pagesRef.current + 1
    try {
      const r = await userApi('/advocate/cases?tab=' + apiTab + '&limit=25&page=' + nextPage)
      if (seq !== seqRef.current) return
      pagesRef.current = Math.max(pagesRef.current, nextPage)
      setRows((prev) => {
        const cur = prev ?? []
        const seen = new Set(cur.map((x) => x.id))
        return [...cur, ...r.data.filter((x) => !seen.has(x.id))]
      })
      setTabMeta(r.meta ?? null)
    } catch {
      /* keep loaded items */
    } finally {
      if (seq === seqRef.current) setLoadingMore(false)
    }
  }, [apiTab, tabMeta, loadingMore])

  useEffect(() => {
    pagesRef.current = 1
    setRows(null)
    setTabMeta(null)
    setLoadingMore(false)
    reload()
  }, [reload])

  useLive('user', { 'case:new': reload, 'request:update': reload, reconnect: reload })

  const counts = tabMeta?.counts ?? cases.stats?.counts
  const shown = rows ?? []
  if (!canSeeCases) {
    const inactive = !me.membership?.active
    return (
      <div className="flex flex-col gap-4">
        <PageHead title="Cases" />
        <Card className="p-5 flex flex-col items-start gap-2.5">
          <p className="font-bold text-[15px]">
            {inactive
              ? me.membership?.revoked
                ? 'Your membership was revoked'
                : me.membership
                  ? 'Your membership has expired'
                  : 'Active membership required'
              : `Client cases are not included in your ${me.membership?.planName ?? 'current'} plan`}
          </p>
          <p className="text-[13.5px] text-muted">
            {inactive ? 'Renew your membership to receive client cases and submit fee quotes.' : 'Upgrade to a membership plan that includes receiving and handling client cases.'}
          </p>
          <Link to="/advocate/membership/plans">
            <Button size="sm">{inactive ? 'Renew plan' : 'Upgrade plan'}</Button>
          </Link>
        </Card>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      <PageHead title="Cases" />
      <div className="flex border-b border-line">
        {[
          ['new', 'New', counts?.new ?? cases.groups.new.length],
          ['active', 'Active', counts?.active ?? cases.groups.active.length],
          ['done', 'Completed', counts?.completed ?? cases.groups.done.length],
        ].map(([k, l, n]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={cx('flex-1 h-[46px] text-[14px] font-semibold border-b-[3px]', tab === k ? 'border-gold text-ink' : 'border-transparent text-muted')}>
            {l} ({n})
          </button>
        ))}
      </div>
      {tab === 'new' && !hasCasePerm ? (
        <Card className="p-5 flex flex-col items-start gap-2.5">
          <p className="font-bold text-[15px]">
            {!me.membership?.active ? 'Renew your membership to accept new requests' : 'New requests require Client Cases on your plan'}
          </p>
          <p className="text-[13.5px] text-muted">Your existing active and completed cases remain accessible in the other tabs.</p>
          <Link to="/advocate/membership/plans">
            <Button size="sm">{!me.membership?.active ? 'Renew plan' : 'Upgrade plan'}</Button>
          </Link>
        </Card>
      ) : error ? (
        <Card className="p-5 flex items-center justify-between gap-3">
          <span className="text-[14px] text-muted">{error}</span>
          <Button size="sm" variant="line" onClick={reload}>
            Try again
          </Button>
        </Card>
      ) : rows === null ? (
        <PageLoader />
      ) : shown.length === 0 ? (
        <EmptyState icon={Briefcase} title="Nothing here yet" sub="Requests assigned by our team appear under New." />
      ) : (
        <>
          {shown.map((c) => (
            <Card key={c.id} className="px-4 py-0.5">
              <CaseRow c={c} meta={meta} />
            </Card>
          ))}
          {tabMeta && tabMeta.page < tabMeta.pages ? (
            <Button variant="line" loading={loadingMore} onClick={loadMore} className="self-center">
              Load more
            </Button>
          ) : null}
        </>
      )}
    </div>
  )
}

/* ---------------- case detail (app: CaseDetail + Chat) ---------------- */

function useCase(id) {
  const [c, setC] = useState(null)
  const [error, setError] = useState('')
  const [errorCode, setErrorCode] = useState('')
  const load = useCallback(async () => {
    try {
      setC((await userApi('/advocate/cases/' + id)).data)
      setError('')
      setErrorCode('')
    } catch (e) {
      setErrorCode(e.code ?? '')
      setError(e.status === 404 ? 'notfound' : errText(e))
    }
  }, [id])
  useEffect(() => {
    load()
  }, [load])
  useLive('user', { 'request:update': (p) => p.number === id && load(), reconnect: load })
  return { c, setC, error, errorCode, load }
}

function CaseDetail({ me, meta, onChanged }) {
  const { id } = useParams()
  const nav = useNavigate()
  const toast = useToast()
  const { c, setC, error, errorCode, load } = useCase(id)
  const caseFile = useCaseFileData(c && c.status !== 'new' && c.status !== 'declined' ? '/advocate/cases/' + id + '/case-file' : null, id)
  const [declining, setDeclining] = useState(false)
  const [confirmDone, setConfirmDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(null)
  const [editingCaseDetails, setEditingCaseDetails] = useState(false)

  if (error === 'notfound') return <Navigate to="/advocate/cases" replace />
  if (errorCode === 'FEATURE_NOT_INCLUDED' || errorCode === 'NO_MEMBERSHIP') {
    return (
      <Card className="p-6 flex flex-col items-start gap-3">
        <p className="font-bold">
          {!me.membership?.active ? 'Active membership required for new cases' : `Client cases are not included in your ${me.membership?.planName} plan`}
        </p>
        <p className="text-[14px] text-muted">{error}</p>
        <Link to="/advocate/membership/plans">
          <Button size="sm">{!me.membership?.active ? 'Renew membership' : 'Upgrade plan'}</Button>
        </Link>
      </Card>
    )
  }
  if (error)
    return (
      <Card className="p-6 flex flex-col items-start gap-3">
        <p className="font-bold">Could not load this case</p>
        <p className="text-[14px] text-muted">{error}</p>
        <Button size="sm" variant="line" onClick={load}>
          Try again
        </Button>
      </Card>
    )
  if (!c) return <PageLoader />

  const st = STATUS[c.status] ?? STATUS.new
  const cat = catOf(meta, c.category)
  // Once paid, the payout fixed at payment time; before that, a preview at today's rates.
  const pay = c.payout ? { base: c.payout.net + c.payout.commission + c.payout.gstOnCommission, ...c.payout } : c.quote ? advocatePayout(c.quote.fee, ratesFor(meta, c.category)) : null
  const r = c.payout ? { commission: c.payout.commissionPercent / 100, gst: c.payout.gstPercent / 100 } : ratesFor(meta, c.category)
  const doneTo = { new: 0, accepted: 1, quoted: 2, paid: 3, done: 4, disputed: 3, refunded: 4, completed: 5 }[c.status] ?? 0
  const step = (i) => (i <= doneTo ? 'done' : i === doneTo + 1 && c.status !== 'refunded' ? 'now' : 'todo')

  const act = async (path, body, msg) => {
    setBusy(true)
    try {
      setC((await userApi('/advocate/cases/' + c.id + path, { method: 'POST', body })).data)
      setDeclining(false)
      onChanged()
      if (msg) toast(msg, 'green')
      if (path === '/accept') setEditingCaseDetails(true)
    } catch (e) {
      toast(errText(e), 'red')
      load()
    } finally {
      setBusy(false)
    }
  }

  const chatOpen = ACTIVE.includes(c.status) || ['completed', 'refunded'].includes(c.status)
  const markDone = async () => {
    setBusy(true)
    try {
      await userApi('/advocate/cases/' + c.id + '/done', { method: 'POST' })
      setConfirmDone(false)
      onChanged()
      load()
      toast('Marked as done. The client will be asked to confirm.', 'green')
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <PageHead title={cat.name} sub={c.id} back="/advocate/cases" right={<Pill tone={st.tone}>{st.label}</Pill>} />
      <div className={cx('grid gap-5', chatOpen && 'lg:grid-cols-[380px_1fr]')}>
        <div className={cx('flex flex-col gap-4 min-w-0', !chatOpen && 'max-w-5xl')}>
          <Card className="p-4 flex items-center gap-3">
            <ClientAvatar size={44} />
            <div className="flex-1">
              <p className="text-[15px] font-bold">{c.clientName}</p>
              <p className="text-[12px] font-medium text-muted">
                {c.district} · prefers {c.lang}
              </p>
            </div>
          </Card>
          <Card className="p-4 flex flex-col gap-2">
            <p className="text-[15px] font-bold">{c.title}</p>
            <p className="text-[13.5px] text-text-2 leading-relaxed">{c.issue}</p>
            <p className="text-[12px] text-muted">Assigned {c.assignedAt ? ago(new Date(c.assignedAt).getTime()) : ''}</p>
            {c.docs.length && c.status !== 'declined' ? (
              <div className="flex flex-wrap gap-2 mt-1">
                {c.docs.map((d) => {
                  const docPath = '/advocate/cases/' + c.id + '/attachments/' + d.id
                  return (
                    <button key={d.id} type="button" onClick={() => setPreview(docPath)} aria-label="View client document" className="rounded-lg overflow-hidden hover:opacity-90">
                      <SecureImage load={userFileUrl} path={docPath} alt="Client document" className="size-16 rounded-lg object-cover" />
                    </button>
                  )
                })}
              </div>
            ) : null}
          </Card>
          <Modal open={!!preview} onClose={() => setPreview(null)} title="Client document">
            {preview ? <SecureImage load={userFileUrl} path={preview} alt="Client document preview" className="w-full max-h-[75vh] object-contain rounded-lg" /> : null}
          </Modal>

          {c.status !== 'declined' ? (
            <Card className="p-4">
              <Timeline
                steps={[
                  { title: 'Assigned to you', state: step(0) },
                  { title: 'Accepted', state: step(1) },
                  { title: 'Quote sent', sub: c.quote ? inr(c.quote.fee) : undefined, state: step(2) },
                  { title: 'Client paid', sub: c.status === 'quoted' ? 'Waiting for the client' : undefined, state: step(3) },
                  { title: c.status === 'disputed' ? 'Disputed' : c.status === 'refunded' ? 'Refunded' : 'Work done', sub: c.status === 'done' ? 'Waiting for the client to confirm' : c.status === 'disputed' ? 'Our team is reviewing' : undefined, state: step(4) },
                  { title: 'Paid to wallet', state: step(5) },
                ]}
              />
            </Card>
          ) : (
            <Note tone="neutral">
              You declined this request{c.declineReason ? ': ' + c.declineReason : ''}. It went back to the admin queue.
            </Note>
          )}

          {c.status !== 'new' && c.status !== 'declined' ? (
            <CaseFileSection
              caseId={c.id}
              caseFile={caseFile.data}
              loading={caseFile.loading}
              error={caseFile.error}
              onRetry={caseFile.reload}
              fileUrlLoader={userFileUrl}
              fileBasePath={'/advocate/cases/' + c.id + '/case-file'}
              fullHistoryTo={'/advocate/cases/' + c.id + '/history'}
              canAdd={ACTIVE.includes(c.status)}
              stageOptions={(meta?.caseStages ?? CASE_STAGES).filter((s) => s !== 'Admin note')}
              onAddEntry={async (payload) => {
                await userApi('/advocate/cases/' + c.id + '/case-file', { method: 'POST', body: payload })
                caseFile.reload()
                load()
                onChanged()
              }}
              onUpdateMeta={
                ACTIVE.includes(c.status)
                  ? async (payload) => {
                      await userApi('/advocate/cases/' + c.id + '/case-meta', { method: 'PATCH', body: payload })
                      caseFile.reload()
                      load()
                      onChanged()
                    }
                  : undefined
              }
            />
          ) : null}
          {editingCaseDetails ? (
            <EditMetaDrawer
              caseId={c.id}
              meta={c.caseMeta ?? caseFile.data?.caseMeta}
              title="Enter case details"
              onClose={() => setEditingCaseDetails(false)}
              onSave={async (payload) => {
                await userApi('/advocate/cases/' + c.id + '/case-meta', { method: 'PATCH', body: payload })
                setEditingCaseDetails(false)
                caseFile.reload()
                load()
                onChanged()
                toast('Case details saved', 'green')
              }}
            />
          ) : null}

          {pay ? (
            <Card className="p-4 flex flex-col gap-2">
              <p className="text-[14px] font-bold">Your payout</p>
              <BillRow label="Fee quoted" value={inr(pay.base)} />
              <BillRow label={'Platform commission (' + pct(r.commission) + ')'} value={'−' + inr(pay.commission)} />
              <BillRow label={'GST on commission (' + pct(r.gst) + ')'} value={'−' + inr(pay.gstOnCommission)} />
              <span className="h-px bg-line" />
              <BillRow label={c.status === 'completed' ? 'Credited to wallet' : 'You will receive'} value={inr(pay.net)} strong />
            </Card>
          ) : null}

          {c.status === 'done' ? <Note tone="neutral">Waiting for the client to confirm. It confirms automatically{c.autoConfirmAt ? ' on ' + dateShort(new Date(c.autoConfirmAt).getTime()) : ''} if they do nothing.</Note> : null}
          {c.status === 'disputed' ? <Note tone="orange">The client raised a dispute: {c.dispute?.reason}. The payment stays on hold while our team reviews it in the chat.</Note> : null}
          {c.status === 'refunded' ? <Note tone="neutral">Our team refunded the client{c.dispute?.note ? ': ' + c.dispute.note : ''}.</Note> : null}

          {declining ? (
            <Card className="p-4 flex flex-col gap-2.5">
              <p className="text-[14px] font-bold">Why are you declining?</p>
              <div className="flex flex-wrap gap-2">
                {(meta?.declineReasons?.length ? meta.declineReasons : DECLINE_REASONS).map((x) => (
                  <Chip key={x} disabled={busy} onClick={() => !busy && act('/decline', { reason: x }, 'Declined. It went back to our team.')}>
                    {x}
                  </Chip>
                ))}
              </div>
            </Card>
          ) : null}

          <div className="flex gap-2.5">
            {c.status === 'new' ? (
              <>
                <Button size="lg" className="flex-1" loading={busy} onClick={() => act('/accept', undefined, 'Accepted. Introduce yourself in the chat.')}>
                  Accept request
                </Button>
                <Button size="lg" variant="line" onClick={() => setDeclining(!declining)}>
                  Decline
                </Button>
              </>
            ) : c.status === 'accepted' || c.status === 'quoted' ? (
              <Button size="lg" className="flex-1" onClick={() => nav('/advocate/cases/' + c.id + '/quote')}>
                {c.status === 'quoted' ? 'Send a new quote' : 'Send quote'}
              </Button>
            ) : c.status === 'paid' ? (
              <Button size="lg" className="flex-1" onClick={() => setConfirmDone(true)}>
                Mark work as done
              </Button>
            ) : c.status === 'declined' ? (
              <Button size="lg" variant="line" onClick={() => nav('/advocate/cases')}>
                Back to cases
              </Button>
            ) : null}
          </div>
          {['accepted', 'quoted', 'paid'].includes(c.status) ? (
            <Link to={'/advocate/transfers?source=' + c.id} className="self-start text-[13px] font-semibold text-muted hover:text-ink">
              Unable to continue? Request case transfer ›
            </Link>
          ) : null}
        </div>

        {chatOpen ? (
          <LiveChat
            number={c.id}
            side="advocate"
            status={c.status}
            closed={['completed', 'refunded'].includes(c.status)}
            onQuote={['accepted', 'quoted'].includes(c.status) ? () => nav('/advocate/cases/' + c.id + '/quote') : undefined}
            headerSlot={
              <div className="flex items-center gap-3 px-4 py-3 border-b border-line">
                <ClientAvatar size={36} />
                <div>
                  <p className="font-bold text-[14px]">{c.clientName}</p>
                  <p className="text-[12px] text-muted">
                    {cat.short} · {c.id}
                  </p>
                </div>
                <MessageCircle className="size-5 text-muted ml-auto" />
              </div>
            }
          />
        ) : null}
      </div>
      <DoneDialog open={confirmDone} busy={busy} onClose={() => setConfirmDone(false)} onConfirm={markDone} />
    </div>
  )
}

/* ---------------- send quote (app: SendQuote) ---------------- */

function DoneDialog({ open, busy, onClose, onConfirm }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Mark as done?"
      footer={
        <>
          <Button variant="line" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={onConfirm}>
            Mark as done
          </Button>
        </>
      }>
      <p className="text-[14px] text-text-2">The client will be asked to confirm. Payment is released after they confirm.</p>
    </Modal>
  )
}

function SendQuote({ me, meta, onChanged }) {
  const { id } = useParams()
  const nav = useNavigate()
  const toast = useToast()
  const { c, error, errorCode, load } = useCase(id)
  const [fee, setFee] = useState('')
  const [scope, setScope] = useState('')
  const [busy, setBusy] = useState(false)
  if (error === 'notfound') return <Navigate to="/advocate/cases" replace />
  if (errorCode === 'FEATURE_NOT_INCLUDED' || errorCode === 'NO_MEMBERSHIP') {
    return (
      <Card className="p-6 flex flex-col items-start gap-3">
        <p className="font-bold">
          {!me.membership?.active ? 'Active membership required for new cases' : `Client cases are not included in your ${me.membership?.planName} plan`}
        </p>
        <p className="text-[14px] text-muted">{error}</p>
        <Link to="/advocate/membership/plans">
          <Button size="sm">{!me.membership?.active ? 'Renew membership' : 'Upgrade plan'}</Button>
        </Link>
      </Card>
    )
  }
  if (error)
    return (
      <Card className="p-6 flex flex-col items-start gap-3">
        <p className="font-bold">Could not load this case</p>
        <p className="text-[14px] text-muted">{error}</p>
        <Button size="sm" variant="line" onClick={load}>
          Try again
        </Button>
      </Card>
    )
  if (!c) return <PageLoader />
  if (!['accepted', 'quoted'].includes(c.status)) return <Navigate to={'/advocate/cases/' + id} replace />
  const r = ratesFor(meta, c.category)
  const n = Number(fee) || 0
  const pay = advocatePayout(n, r)
  const send = async () => {
    setBusy(true)
    try {
      await userApi('/advocate/cases/' + c.id + '/quote', { method: 'POST', body: { fee: n, scope: scope.trim() } })
      onChanged()
      nav('/advocate/cases/' + c.id, { replace: true })
    } catch (e) {
      toast(errText(e), 'red')
      setBusy(false)
    }
  }
  return (
    <form
      className="flex flex-col gap-4 max-w-5xl"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy && n >= 100 && scope.trim().length >= 10) send()
      }}>
      <PageHead title="Send a fee quote" sub={c.id + ' · ' + c.clientName} back />
      <div className="grid lg:grid-cols-[1fr_360px] gap-6 items-start">
        <Card className="p-5 flex flex-col gap-4 min-w-0">
          <Field label="Your fee (₹)" prefix="₹" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/\D/g, '').slice(0, 7))} autoFocus />
          <Field label="What this fee covers" as="textarea" value={scope} onChange={(e) => setScope(e.target.value)} maxLength={600} placeholder="e.g. Drafting and filing the petition, 2 court appearances" />
        </Card>
        <div className="flex flex-col gap-4 lg:sticky lg:top-24">
          <Card className="p-4 flex flex-col gap-2">
            <p className="text-[14px] font-bold">What you will receive</p>
            <BillRow label="Client pays (before GST)" value={inr(pay.base)} />
            <BillRow label={'Platform commission (' + pct(r.commission) + ')'} value={'−' + inr(pay.commission)} />
            <BillRow label={'GST on commission (' + pct(r.gst) + ')'} value={'−' + inr(pay.gstOnCommission)} />
            <span className="h-px bg-line" />
            <BillRow label="You receive" value={inr(pay.net)} strong />
          </Card>
          <Note tone="neutral">If the client uses an offer, commission and GST are calculated on the discounted amount. The commission rate is set by Vakeel Bhai.</Note>
          <Button type="submit" size="lg" loading={busy} disabled={n < 100 || scope.trim().length < 10}>
            Send quote in chat
          </Button>
        </div>
      </div>
    </form>
  )
}

/* ---------------- membership card (app: MembershipCardScreen) ---------------- */

function MembershipCardPage({ me }) {
  const m = me.membership
  if (!m) {
    return (
      <div className="flex flex-col gap-4 max-w-4xl">
        <PageHead title="Membership card" back />
        <Card className="p-5 flex flex-col items-start gap-3">
          <p className="font-bold text-[15px]">No active membership</p>
          <p className="text-[13.5px] text-muted">Choose a membership plan to activate plan features.</p>
          <Link to="/advocate/membership/plans">
            <Button size="sm">Choose a plan</Button>
          </Link>
        </Card>
      </div>
    )
  }
  const mf = m.active ? m.features : m.planFeatures
  return (
    <div className="flex flex-col gap-4 max-w-5xl">
      <PageHead title="Membership card" back />
      <div className="grid lg:grid-cols-[380px_1fr] gap-6 items-start">
        <div className="flex flex-col gap-4 lg:sticky lg:top-24">
          <div className="rounded-2xl bg-ink p-5 text-white flex flex-col gap-4 shadow-pop">
            <div className="flex items-center justify-between">
              <img src={IMG.wordmarkWhite} alt="Vakeel Bhai" className="h-6" />
              <span className="text-[11px] font-bold uppercase tracking-wide text-gold">Verified advocate</span>
            </div>
            <div className="flex items-center gap-3">
              {me.hasPhoto ? <SecureImage load={userFileUrl} path="/advocate/photo" alt="" className="size-14 rounded-full object-cover ring-2 ring-gold" /> : null}
              <div>
                <p className="font-serif font-bold text-[18px]">Adv. {me.user.name}</p>
                <p className="text-[12px] text-on-ink-muted">Enrolment {me.enrolmentNumber}</p>
              </div>
            </div>
            <div className="flex justify-between text-[12px]">
              <span className="text-on-ink-muted">Member ID</span>
              <span className="font-bold text-gold">{m.memberId}</span>
            </div>
          </div>
          <Note icon={ShieldCheck}>
            {m.revoked
              ? 'Your previous membership was revoked. Purchasing a plan starts a new period today.'
              : m.active || m.upcoming?.length
                ? `Renewing extends your membership from the end of your latest period (${dateShort(new Date(m.totalEndAt ?? m.endAt).getTime())}).`
                : `Your previous membership expired on ${dateShort(new Date(m.endAt).getTime())}. Renewing starts a new period today.`}
          </Note>
          <Link to="/advocate/membership/plans">
            <Button variant="line" className="w-full">
              Renew or change plan
            </Button>
          </Link>
        </div>
        <div className="flex flex-col gap-4 min-w-0">
          <Card className="p-4 flex flex-col gap-2.5">
            <BillRow label="Plan" value={m.planName + (m.durationLabel ? ' (' + m.durationLabel + ')' : '')} />
            <BillRow label="Member ID" value={m.memberId} />
            <BillRow label="Started" value={dateShort(new Date(m.startAt).getTime())} />
            <BillRow label="Valid till" value={dateShort(new Date(m.endAt).getTime())} />
            <BillRow label="Status" value={m.active ? 'Active' : m.revoked ? 'Revoked' : 'Expired'} tone={m.active ? 'green' : undefined} />
          </Card>
          <Card className="p-4 flex flex-col gap-2.5">
            <p className="text-[14px] font-bold">Plan permissions & benefits</p>
            {[
              { key: 'listedInExplore', label: 'Listed in Explore directory' },
              { key: 'receiveClientCases', label: 'Receive & handle client cases' },
            ].map((f) => {
              const on = m.active && (mf ? !!mf[f.key] : true)
              return (
                <p key={f.key} className={cx('flex items-center gap-2.5 text-[13px] font-medium', on ? 'text-text-2' : 'text-muted')}>
                  {on ? <Check className="size-[18px] text-green shrink-0" /> : <X className="size-[18px] text-muted shrink-0" />}
                  <span className={on ? undefined : 'line-through'}>{f.label}</span>
                  {!on ? <span className="text-[11px] font-semibold text-muted">({m.active ? 'Not included' : 'Inactive'})</span> : null}
                </p>
              )
            })}
            {(m.benefits ?? []).map((b) => (
              <p key={b} className="flex items-center gap-2.5 text-[13px] font-medium text-text-2">
                <Check className="size-[18px] text-green shrink-0" /> {b}
              </p>
            ))}
          </Card>
          {m.upcoming?.length ? (
            <Card className="p-4 flex flex-col gap-3">
              <p className="text-[14px] font-bold">Upcoming stacked memberships</p>
              {m.upcoming.map((u, idx) => (
                <div key={idx} className="border-t border-line-soft pt-2.5 first:border-0 first:pt-0 flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[13.5px] font-bold">
                      {u.planName} ({u.durationLabel})
                    </p>
                    <Pill tone="gold" dot={false}>
                      Queued
                    </Pill>
                  </div>
                  <p className="text-[12.5px] text-muted">
                    Starts {dateShort(new Date(u.startAt).getTime())} · Valid till {dateShort(new Date(u.endAt).getTime())}
                  </p>
                  <p className="text-[12px] text-text-2">
                    Explore: {u.features?.listedInExplore ? 'Included' : 'Not included'} · Client cases: {u.features?.receiveClientCases ? 'Included' : 'Not included'}
                  </p>
                </div>
              ))}
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  )
}

/* ---------------- wallet + profile ---------------- */

/** The advocate's wallet from the API, refreshed when cases change. */
function useAdvWallet(type = 'all') {
  const [w, setW] = useState(null)
  const [meta, setMeta] = useState(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const seqRef = useRef(0)
  const qType = ['earn', 'hold', 'adjustment'].includes(type) ? type : 'all'
  const load = useCallback(async () => {
    const seq = ++seqRef.current
    try {
      const res = await userApi('/advocate/wallet?limit=25&page=1&type=' + qType)
      if (seq !== seqRef.current) return
      setW(res.data)
      setMeta(res.meta ?? null)
      setError('')
    } catch (e) {
      if (seq !== seqRef.current) return
      setError(errText(e))
    }
  }, [qType])
  const loadMore = useCallback(async () => {
    if (!meta || meta.page >= meta.pages || loadingMore) return
    const seq = seqRef.current
    setLoadingMore(true)
    try {
      const res = await userApi('/advocate/wallet?limit=25&page=' + (meta.page + 1) + '&type=' + qType)
      if (seq !== seqRef.current) return
      setW((prev) => {
        if (!prev) return res.data
        const seen = new Set(prev.tx.map((t) => t.id))
        return { ...res.data, tx: [...prev.tx, ...res.data.tx.filter((t) => !seen.has(t.id))] }
      })
      setMeta(res.meta ?? null)
    } catch {
      /* keep current */
    } finally {
      if (seq === seqRef.current) setLoadingMore(false)
    }
  }, [meta, loadingMore, qType])
  useEffect(() => {
    load()
  }, [load])
  useLive('user', { 'request:update': load, notification: (n) => n?.link?.kind === 'wallet' && load(), reconnect: load })
  return { w, meta, loadingMore, loadMore, error, load }
}

const TX_FILTERS = [
  ['all', 'All', null],
  ['earn', 'Earnings', (t) => t.type === 'earn'],
  // A hold row stays in the ledger after it ends; only the ones still held count here.
  ['hold', 'On hold', (t) => t.type === 'hold' && (!t.status || t.status === 'On hold')],
  ['withdraw', 'Withdrawals', (t) => ['withdraw', 'withdraw_reversal'].includes(t.type)],
  ['adjustment', 'Adjustments', (t) => t.type === 'adjustment'],
]

/* ---------------- wallet (app: AdvWallet) ---------------- */

function WalletPage() {
  const nav = useNavigate()
  const [f, setF] = useState('all')
  const [open, setOpen] = useState(null)
  const { w, meta, loadingMore, loadMore, error, load } = useAdvWallet(f)
  if (error)
    return (
      <Card className="p-6 flex flex-col items-start gap-3">
        <p className="font-bold">Could not load your wallet</p>
        <p className="text-[14px] text-muted">{error}</p>
        <Button size="sm" variant="line" onClick={load}>
          Try again
        </Button>
      </Card>
    )
  if (!w) return <PageLoader />
  const match = TX_FILTERS.find((x) => x[0] === f)[2]
  const rows = match ? w.tx.filter(match) : w.tx
  const dest = w.account ? w.account.upi || 'Bank ••' + w.account.accountLast4 : null
  return (
    <div className="flex flex-col gap-4 max-w-5xl">
      <PageHead
        title="Wallet"
        right={
          <Link to="/advocate/wallet/bank" className="text-[13px] font-semibold text-gold-text px-2 py-2">
            Bank & UPI
          </Link>
        }
      />
      <div className="grid lg:grid-cols-[360px_1fr] gap-6 items-start">
        <div className="rounded-[18px] bg-ink p-5 flex flex-col gap-3.5 lg:sticky lg:top-24">
          <div>
            <p className="text-[12px] font-medium text-on-ink-muted">Available to withdraw</p>
            <p className="text-[32px] font-extrabold text-white">{inr(w.balance)}</p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-[10px] bg-ink-2 p-2.5">
              <p className="text-[11px] font-medium text-on-ink-muted">On hold</p>
              <p className="text-[14px] font-bold text-white">{inr(w.hold)}</p>
              <p className="text-[10.5px] font-medium text-[#8A857A]">until client confirms</p>
            </div>
            <div className="rounded-[10px] bg-ink-2 p-2.5">
              <p className="text-[11px] font-medium text-on-ink-muted">Lifetime earned</p>
              <p className="text-[14px] font-bold text-white">{inr(w.lifetime)}</p>
              <p className="text-[10.5px] font-medium text-[#8A857A]">after commission</p>
            </div>
          </div>
          <Button disabled={!!dest && w.balance <= 0} onClick={() => nav(dest ? '/advocate/wallet/withdraw' : '/advocate/wallet/bank')}>{dest ? 'Withdraw to ' + dest : 'Add bank to withdraw'}</Button>
        </div>
        <div className="flex flex-col gap-3 min-w-0">
          <div className="flex flex-wrap gap-2">
            {TX_FILTERS.map(([k, l]) => (
              <Chip
                key={k}
                active={f === k}
                onClick={() => {
                  setF(k)
                  setOpen(null)
                }}>
                {l}
              </Chip>
            ))}
          </div>
      {rows.length === 0 ? (
        <EmptyState title="Nothing here yet" />
      ) : (
        rows.map((t) => {
          const inc = t.amount > 0 && ['earn', 'withdraw_reversal', 'adjustment'].includes(t.type)
          const shown = t.amount || t.hold
          return (
            <Card
              key={t.id}
              role={t.lines.length ? 'button' : undefined}
              tabIndex={t.lines.length ? 0 : undefined}
              aria-expanded={t.lines.length ? open === t.id : undefined}
              className={cx('p-4 flex flex-col gap-2', t.lines.length && 'cursor-pointer')}
              onClick={t.lines.length ? () => setOpen(open === t.id ? null : t.id) : undefined}
              onKeyDown={
                t.lines.length
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setOpen(open === t.id ? null : t.id)
                      }
                    }
                  : undefined
              }>
              <div className="flex items-center gap-3">
                <span className={cx('grid size-10 place-items-center rounded-[10px]', inc ? 'bg-green-soft' : 'bg-surface-2')}>
                  {inc ? <ArrowDownLeft className="size-[19px] text-green" /> : t.type === 'hold' ? <Clock className="size-[19px] text-text-2" /> : <ArrowUpRight className="size-[19px] text-text-2" />}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-[14px] font-bold">{t.title}</p>
                  <p className="text-[12px] text-muted truncate">{(t.sub ? t.sub + ' · ' : '') + dateShort(new Date(t.at).getTime())}</p>
                </div>
                <div className="text-right">
                  <p className={cx('text-[15px] font-extrabold', inc && 'text-green')}>{(inc ? '+' : '') + inr(shown)}</p>
                  {t.status ? <p className="text-[11px] font-semibold text-muted">{t.status}</p> : null}
                </div>
              </div>
              {t.lines.length && open === t.id ? (
                <div className="rounded-[10px] bg-page p-3 flex flex-col gap-1.5">
                  {t.lines.map((l) => (
                    <BillRow key={l.k} label={l.k} value={(l.v < 0 ? '−' : '') + inr(Math.abs(l.v))} />
                  ))}
                </div>
              ) : null}
            </Card>
          )
        })
      )}
      {meta && meta.page < meta.pages ? (
        <Button variant="line" loading={loadingMore} onClick={loadMore} className="self-center">
          Load more
        </Button>
      ) : null}
        </div>
      </div>
    </div>
  )
}

/* ---------------- withdraw (app: Withdraw) ---------------- */

function Withdraw({ meta }) {
  const nav = useNavigate()
  const toast = useToast()
  const { w, error, load } = useAdvWallet()
  const [amt, setAmt] = useState(null)
  const [busy, setBusy] = useState(false)
  if (error)
    return (
      <Card className="p-6 flex flex-col items-start gap-3">
        <p className="font-bold">Could not load your wallet</p>
        <p className="text-[14px] text-muted">{error}</p>
        <Button size="sm" variant="line" onClick={load}>
          Try again
        </Button>
      </Card>
    )
  if (!w) return <PageLoader />
  if (!w.account) return <Navigate to="/advocate/wallet/bank" replace />
  const minW = meta?.minWithdrawal ?? null
  const value = amt ?? String(w.balance)
  const n = Number(value) || 0
  const ok = n > 0 && n <= w.balance && (!minW || n >= minW)
  const submit = async () => {
    setBusy(true)
    try {
      await userApi('/advocate/withdrawals', { method: 'POST', body: { amount: n } })
      toast(inr(n) + ' requested. It reaches your account after our team approves it.', 'green')
      nav('/advocate/wallet', { replace: true })
    } catch (e) {
      toast(errText(e), 'red')
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-4 max-w-5xl">
      <PageHead title="Withdraw" back />
      <div className="grid lg:grid-cols-[1fr_360px] gap-6 items-start">
        <Card className="p-5 flex flex-col gap-4 min-w-0">
          <Field
            label="Amount (₹)"
            prefix="₹"
            inputMode="decimal"
            value={value}
            onChange={(e) => {
              const v = e.target.value
              if (v === '' || /^\d{0,7}(\.\d{0,2})?$/.test(v)) setAmt(v)
            }}
            hint={'Available: ' + inr(w.balance) + (minW ? ' · minimum ' + inr(minW) : '')}
          />
          <div className="flex flex-wrap gap-2">
            {(meta?.withdrawalAmounts ?? [])
              .filter((v) => v <= w.balance && (!minW || v >= minW))
              .map((v) => (
                <Chip key={v} onClick={() => setAmt(String(v))}>
                  {inr(v)}
                </Chip>
              ))}
            <Chip onClick={() => setAmt(String(w.balance))}>All</Chip>
          </div>
          <Note tone="neutral">Our team approves withdrawals and transfers the money, usually within 2 working days.</Note>
        </Card>
        <div className="flex flex-col gap-4 lg:sticky lg:top-24">
          <Link to="/advocate/wallet/bank" className="card flex items-center gap-3 px-4 py-3.5">
            <Landmark className="size-5 text-muted" />
            <span className="flex-1">
              <span className="block text-[14px] font-semibold">{w.account.upi || 'Bank account ••' + w.account.accountLast4}</span>
              <span className="block text-[12px] text-muted">{w.account.holder}</span>
            </span>
            <ChevronRight className="size-4 text-muted" />
          </Link>
          <Button size="lg" loading={busy} disabled={!ok} onClick={submit}>
            Withdraw {inr(n)}
          </Button>
        </div>
      </div>
    </div>
  )
}

/* ---------------- bank and UPI (app: Bank) ---------------- */

function Bank({ me }) {
  const nav = useNavigate()
  const toast = useToast()
  const [cur, setCur] = useState(undefined)
  const [loadErr, setLoadErr] = useState('')
  const [f, setF] = useState({ holder: '', account: '', ifsc: '', upi: '' })
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => {
    setLoadErr('')
    userApi('/advocate/payout-account')
      .then((j) => {
        setCur(j.data)
        setF({ holder: j.data?.holder || me.user.name, account: '', ifsc: j.data?.ifsc || '', upi: j.data?.upi || '' })
      })
      .catch((e) => setLoadErr(errText(e)))
  }, [me.user.name])
  useEffect(load, [load])
  if (loadErr)
    return (
      <Card className="p-6 flex flex-col items-start gap-3 max-w-xl">
        <p className="font-bold">Could not load bank details</p>
        <p className="text-[14px] text-muted">{loadErr}</p>
        <Button size="sm" variant="line" onClick={load}>
          Try again
        </Button>
      </Card>
    )
  if (cur === undefined) return <PageLoader />
  const saved = !!cur?.accountLast4
  // The account number is never sent back to the browser: left empty, the saved one is kept.
  const bankOk = (f.account ? f.account.length >= 9 : saved) && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(f.ifsc)
  const bankEmpty = !f.account && !f.ifsc
  const upiOk = /^[a-z0-9.\-_]{2,256}@[a-z]{2,64}$/.test(f.upi)
  const ok = f.holder.trim().length >= 2 && (bankOk || upiOk) && (bankOk || bankEmpty) && (upiOk || !f.upi)
  const save = async () => {
    setBusy(true)
    try {
      await userApi('/advocate/payout-account', { method: 'PUT', body: { holder: f.holder.trim(), upi: f.upi, ifsc: f.ifsc, account: f.account } })
      toast('Saved', 'green')
      if (window.history.length > 1) nav(-1)
      else nav('/advocate/wallet', { replace: true })
    } catch (e) {
      toast(errText(e), 'red')
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-4 max-w-4xl">
      <PageHead title="Bank and UPI" back />
      <div className="grid lg:grid-cols-[1fr_320px] gap-6 items-start">
        <Card className="p-5 flex flex-col gap-4 min-w-0">
          <Field label="Account holder name" value={f.holder} onChange={(e) => setF({ ...f, holder: e.target.value })} maxLength={80} />
          <Field label="Account number" inputMode="numeric" value={f.account} onChange={(e) => setF({ ...f, account: e.target.value.replace(/\D/g, '').slice(0, 18) })} placeholder={cur?.accountLast4 ? 'Saved ••' + cur.accountLast4 + ' · leave empty to keep it' : ''} />
          <Field label="IFSC" value={f.ifsc} onChange={(e) => setF({ ...f, ifsc: e.target.value.toUpperCase().slice(0, 11) })} placeholder="e.g. HDFC0001234" />
          <p className="text-center text-[13px] font-bold text-muted">or</p>
          <Field label="UPI ID" value={f.upi} onChange={(e) => setF({ ...f, upi: e.target.value.trim().toLowerCase() })} placeholder="name@bank" />
        </Card>
        <div className="flex flex-col gap-4 lg:sticky lg:top-24">
          <Note icon={ShieldCheck}>The account must be in your name. Our team checks it before the first payout. The account number is stored encrypted.</Note>
          <Button size="lg" loading={busy} disabled={!ok} onClick={save}>
            Save
          </Button>
        </div>
      </div>
    </div>
  )
}

function Profile({ me, meta, onLogout, onDeleteAccount }) {
  const nav = useNavigate()
  const toast = useToast()
  const [showPractice, setShowPractice] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const removeAccount = async () => {
    setDeleting(true)
    try {
      await onDeleteAccount()
    } catch (e) {
      toast(errText(e), 'red')
      setDeleting(false)
    }
  }
  const row = (Icon, title, sub, onClick) => (
    <button onClick={onClick} className="w-full flex items-center gap-3 px-4 py-3.5 border-t border-line-soft first:border-0 text-left hover:bg-page">
      <Icon className="size-5 text-muted" />
      <span className="flex-1">
        <span className="block text-[14px] font-semibold">{title}</span>
        {sub ? <span className="block text-[12px] text-muted">{sub}</span> : null}
      </span>
      <ChevronRight className="size-4 text-muted" />
    </button>
  )
  return (
    <div className="flex flex-col gap-4 max-w-5xl">
      <PageHead title="Profile" />
      <div className="grid lg:grid-cols-[360px_1fr] gap-6 items-start">
        <div className="flex flex-col gap-4 lg:sticky lg:top-24">
          <Card className="p-5 flex items-center gap-4">
            {me.hasPhoto ? <SecureImage load={userFileUrl} path="/advocate/photo" alt="" className="size-14 rounded-full object-cover ring-2 ring-gold" /> : <ClientAvatar size={56} />}
            <div className="min-w-0">
              <p className="font-bold text-[17px]">
                Adv. {me.user.name} <ShieldCheck className="inline size-4 text-green" />
              </p>
              <p className="text-[13px] text-muted">
                {me.enrolmentNumber} · {me.district}
              </p>
            </div>
          </Card>
          <Card className="overflow-hidden lg:hidden">
            {row(
              IdCard,
              'Membership card',
              me.membership ? me.membership.planName + ' · ' + me.membership.memberId : 'No active membership',
              () => nav('/advocate/membership'),
            )}
            {row(Car, 'e-Challan', 'Vehicles and challan receipts', () => nav('/advocate/challan'))}
            {row(FileCheck2, 'ITR filing', 'File your Income Tax Return', () => nav('/advocate/itr'))}
            {row(FileText, 'My invoices', 'GST invoices for payments', () => nav('/advocate/invoices'))}
            {row(Tag, 'Offers & coupons', 'Discounts for membership, e-Challan & ITR', () => nav('/advocate/offers'))}
            {row(FileCheck, 'My documents', me.documents.every((d) => d.status === 'approved') ? 'All approved' : 'View verification status', () => document.getElementById('adv-docs')?.scrollIntoView({ behavior: 'smooth' }))}
            {row(Briefcase, 'Practice details', me.practice.map((k) => catOf(meta, k).short).join(', '), () => setShowPractice((v) => !v))}
            {row(MessageCircle, 'Help and support', 'Write to the Vakeel Bhai team', () => nav('/advocate/help'))}
          </Card>
          <div className="flex flex-wrap gap-2">
            <Button variant="line" onClick={() => setConfirmDel(true)}>
              Delete account
            </Button>
            <Button variant="danger" icon={LogOut} onClick={onLogout}>
              Log out
            </Button>
          </div>
        </div>
        <div className="flex flex-col gap-4 min-w-0">
          <Card className={cx('p-4 flex-col gap-2', showPractice ? 'flex' : 'hidden lg:flex')}>
            <p className="text-[14px] font-bold">Practice details</p>
            <BillRow label="Practice areas" value={me.practice.map((k) => catOf(meta, k).short).join(', ')} />
            <BillRow label="Experience" value={me.experienceYears != null ? me.experienceYears + ' years' : '—'} />
            <BillRow label="Courts" value={me.courts || '—'} />
            <BillRow label="District" value={me.district || '—'} />
            <BillRow label="Enrolment no." value={me.enrolmentNumber || '—'} />
            <BillRow label="COP no." value={me.copNumber || '—'} />
          </Card>
          <DocsList me={me} />
        </div>
      </div>
      <Modal
        open={confirmDel}
        onClose={() => !deleting && setConfirmDel(false)}
        title="Delete your account?"
        footer={
          <Button variant="danger" loading={deleting} onClick={removeAccount}>
            Delete my account
          </Button>
        }>
        <p className="text-[14px] text-text-2">This erases your name and email and logs you out everywhere. Payment and case records are kept as the law requires. It cannot be undone.</p>
      </Modal>
    </div>
  )
}

const DOC_TONE = { approved: ['Approved', 'green'], rejected: ['Needs re-upload', 'red'], reupload: ['Needs re-upload', 'red'], uploaded: ['Under review', 'blue'], missing: ['Missing', 'neutral'] }

function DocsList({ me }) {
  return (
    <Card id="adv-docs" className="px-4 py-1">
      <p className="py-2.5 text-[14px] font-bold">My documents</p>
      {me.documents.map((d) => {
        const [label, tone] = DOC_TONE[d.status] ?? [d.status || 'Uploaded', 'neutral']
        return (
          <div key={d.key} className="flex items-center gap-3 py-2.5 border-t border-line-soft">
            {d.status !== 'missing' ? (
              <SecureImage load={userFileUrl} path={'/advocate/documents/' + d.key + '/file'} version={d.version} alt="" className="size-10 rounded-lg object-cover bg-surface-2" />
            ) : (
              <span className="size-10 rounded-lg bg-surface-2 grid place-items-center text-muted text-[11px]">—</span>
            )}
            <span className="flex-1 text-[13px] font-semibold">{d.title}</span>
            <Pill tone={tone} dot={false}>
              {label}
            </Pill>
          </div>
        )
      })}
    </Card>
  )
}
