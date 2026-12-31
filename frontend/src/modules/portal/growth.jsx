/* eslint-disable react-refresh/only-export-components */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Copy, FileText, Gift, MessageCircle, Receipt, Share2, Tag } from 'lucide-react'
import { BillRow, Button, Card, EmptyState, Field, Note, PageLoader, Pill, Select, Timeline, useToast } from '@/components/ui'
import { errText, publicApi, uploadForm, userApi } from '@/lib/api'
import { useLive } from '@/lib/live'
import { useGatewayPay } from '@/lib/pay'
import { inr } from '@/lib/money'
import { dateShort, time } from '@/lib/format'
import { CouponBox, PageHead } from './common'
import { ChecklistDetailCard, ChecklistStager, useDynamicChecklist } from './DocChecklist'

/**
 * Offers, refer and earn, GST filing and invoices on the website (Phase 4b/5).
 * SAME FLOW AS THE APP (mobile-app/src/screens/client.tsx, services.tsx). All on the API.
 */
const when = (d) => (d ? dateShort(new Date(d).getTime()) + ', ' + time(new Date(d).getTime()) : '')
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

function usePagedApi(path, pageSize = 25) {
  const [data, setData] = useState(null)
  const [meta, setMeta] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [n, setN] = useState(0)
  const pagesRef = useRef(1)
  useEffect(() => {
    if (!path) return
    let live = true
    setLoading(true)
    const sep = path.includes('?') ? '&' : '?'
    const fetchLimit = Math.min(100, pagesRef.current * pageSize)
    pagesRef.current = Math.max(1, Math.ceil(fetchLimit / pageSize))
    userApi(path + sep + 'limit=' + fetchLimit + '&page=1')
      .then((j) => live && (setData(j.data), setMeta(j.meta ?? null), setError(''), setLoading(false)))
      .catch((e) => live && (setError(errText(e)), setLoading(false)))
    return () => {
      live = false
    }
  }, [path, pageSize, n])
  const loadMore = useCallback(() => {
    if (!path || !meta || meta.page >= meta.pages || loadingMore) return
    setLoadingMore(true)
    const sep = path.includes('?') ? '&' : '?'
    const nextPage = pagesRef.current + 1
    userApi(path + sep + 'limit=' + pageSize + '&page=' + nextPage)
      .then((j) => {
        pagesRef.current = Math.max(pagesRef.current, nextPage)
        setData((prev) => {
          const map = new Map((prev ?? []).map((x) => [x.id ?? x.payment, x]))
          for (const item of j.data) map.set(item.id ?? item.payment, item)
          return [...map.values()]
        })
        setMeta(j.meta ?? null)
      })
      .catch((e) => setError(errText(e)))
      .finally(() => setLoadingMore(false))
  }, [path, pageSize, meta, loadingMore])
  return { data, meta, error, loading, loadingMore, loadMore, reload: useCallback(() => setN((x) => x + 1), []) }
}

function useApi(path) {
  const [s, setS] = useState({ data: null, error: '', loading: true })
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!path) return
    let live = true
    setS((x) => ({ ...x, loading: true }))
    userApi(path)
      .then((j) => live && setS({ data: j.data, error: '', loading: false }))
      .catch((e) => live && setS({ data: null, error: errText(e), loading: false }))
    return () => {
      live = false
    }
  }, [path, n])
  return { ...s, reload: useCallback(() => setN((x) => x + 1), []) }
}

function Failed({ error, onRetry }) {
  return (
    <Card className="p-6 flex flex-col items-start gap-3 max-w-lg">
      <p className="font-bold">Could not load this page</p>
      <p className="text-[14px] text-muted">{error}</p>
      <Button size="sm" variant="line" onClick={onRetry}>Try again</Button>
    </Card>
  )
}

/** Open a payment's GST invoice PDF in a new tab (a short-lived signed link). */
export async function openInvoice(paymentId) {
  const tab = window.open('', '_blank')
  try {
    const j = await userApi('/payments/' + paymentId + '/invoice-link')
    if (tab) tab.location.href = API + j.data.path
    else window.location.href = API + j.data.path
  } catch (e) {
    tab?.close()
    throw e
  }
}

/* ---------------- banners ---------------- */

const LINK_TO = { offers: '/app/offers', challan: '/app/challan', categories: '/app/new', gst: '/app/gst', itr: '/app/itr' }

/** Home banners: exactly what the admin has switched on, nothing when there are none. */
export function useBanners() {
  const [list, setList] = useState([])
  useEffect(() => {
    publicApi('/banners?audience=client')
      .then((j) => {
        setList(
          j.data.map((b) => ({
            id: b.id,
            title: b.title,
            sub: b.sub,
            tag: b.tag,
            img: b.hasImage ? API + '/api/banners/' + b.id + '/image?v=' + b.imageVersion : null,
            art: b.link?.kind === 'category' ? b.link.value : b.link?.kind === 'challan' ? 'challan' : null,
            to: b.link?.kind === 'category' ? '/app/new?category=' + b.link.value : LINK_TO[b.link?.kind] ?? null,
          })),
        )
      })
      .catch(() => {})
  }, [])
  return list
}

/* ---------------- offers ---------------- */

const SCOPE_LABELS = { service: 'Legal Services', membership: 'Memberships', challan: 'e-Challan', gst: 'GST Filing', itr: 'ITR Filing' }

function offerScopeText(o, catName, planName) {
  const scopes = o.scopes?.length ? o.scopes : [o.scope === 'multi' ? 'service' : o.scope]
  const sub = o.subcategories ?? {}
  return scopes
    .map((sc) => {
      const lbl = SCOPE_LABELS[sc] ?? sc
      if (sc === 'service') {
        const list = sub.service?.length ? sub.service : o.categories ?? []
        return list.length ? lbl + ' (' + list.map((k) => catName[k] ?? k).join(', ') + ')' : 'All legal services'
      }
      if (sc === 'membership') {
        const list = sub.membership ?? []
        return list.length ? lbl + ' (' + list.map((id) => planName[id] ?? id).join(', ') + ')' : 'All membership plans'
      }
      if (sc === 'gst' || sc === 'itr') {
        const list = sub[sc] ?? []
        return list.length ? lbl + ' (' + list.join(', ') + ')' : 'All ' + lbl
      }
      return lbl
    })
    .join(' · ')
}

export function OffersPage({ meta, apiBase = '/client', back = true }) {
  const { data, error, reload } = useApi(apiBase + '/offers')
  const toast = useToast()
  const catName = Object.fromEntries((meta?.categories ?? []).map((c) => [c.key, c.short || c.name]))
  const planName = Object.fromEntries((meta?.plans ?? []).map((p) => [p.id, p.name]))
  const fallback = apiBase === '/advocate' ? '/advocate' : '/app'
  if (error) return <Failed error={error} onRetry={reload} />
  if (!data) return <PageLoader />
  return (
    <div className="flex flex-col gap-4 max-w-6xl">
      <PageHead title="Offers" sub="Apply a code at checkout. Automatic offers apply by themselves." back={back} backFallback={fallback} />
      {data.length === 0 ? (
        <EmptyState icon={Tag} title="No offers right now" sub="New offers appear here when Vakeel Bhai runs them." />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.map((o) => (
            <Card key={o.id} className="overflow-hidden">
              <div className="bg-ink p-5 text-white flex flex-col gap-1">
                <span className="text-[26px] font-extrabold text-gold">{o.label}</span>
                <span className="font-semibold">{o.title}</span>
              </div>
              <div className="p-4 flex flex-col gap-2">
                {o.description ? <p className="text-[13px] text-text-2">{o.description}</p> : null}
                <p className="text-[12px] text-muted">
                  {offerScopeText(o, catName, planName) + (o.minOrder ? ' · fee from ' + inr(o.minOrder) : '') + (o.firstServiceOnly ? ' · first paid service only' : '') + ' · till ' + dateShort(new Date(o.endAt).getTime())}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {o.code ? (
                    <button
                      type="button"
                      onClick={() => navigator.clipboard?.writeText(o.code).then(() => toast('Code copied', 'green')).catch(() => toast('Could not copy', 'red'))}
                      className="flex items-center gap-2 rounded-lg border border-dashed border-gold bg-gold-wash px-3 py-1.5 font-extrabold text-gold-text tracking-wide">
                      {o.code} <Copy className="size-3.5" />
                    </button>
                  ) : (
                    <Pill tone="blue">Applies automatically</Pill>
                  )}
                  <span className={o.used ? 'text-[12px] font-semibold text-muted' : 'text-[12px] font-semibold text-green'}>{o.used ? 'Used' : 'Available'}</span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      <p className="text-[12px] text-muted">Discounts apply to eligible service and platform charges (never government e-Challan fines). GST is calculated after the discount.</p>
    </div>
  )
}

/* ---------------- refer and earn ---------------- */

export function ReferPage() {
  const toast = useToast()
  const { data: r, error, reload } = useApi('/client/referral')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  if (error) return <Failed error={error} onRetry={reload} />
  if (!r) return <PageLoader />
  const reward = r.reward == null ? 'a reward' : r.rewardType === 'flat' ? inr(r.reward) : r.reward + '% of their first fee'
  const share = 'Get legal help from verified advocates on Vakeel Bhai. Use my code ' + r.code + ' when you sign up.'
  const apply = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await userApi('/client/referral/apply', { method: 'POST', body: { code: code.trim().toUpperCase() } })
      toast('Code applied', 'green')
      reload()
    } catch (err) {
      toast(errText(err), 'red')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-4 max-w-5xl">
      <PageHead title="Refer and earn" />
      <div className="grid lg:grid-cols-[380px_1fr] gap-6 items-start">
        <div className="rounded-2xl bg-ink p-6 text-center flex flex-col items-center gap-3 lg:sticky lg:top-24">
          <Gift className="size-10 text-gold" />
          <p className="font-serif font-bold text-[24px] text-white">Earn {reward} for every friend</p>
          <p className="text-[13.5px] text-on-ink">When a friend joins with your code and completes their first paid service, the reward lands in your wallet.{r.monthlyCap ? ' Up to ' + inr(r.monthlyCap) + ' a month.' : ''}</p>
          <button
            type="button"
            onClick={() => navigator.clipboard?.writeText(r.code).then(() => toast('Code copied', 'green')).catch(() => toast('Could not copy', 'red'))}
            className="flex items-center gap-2 rounded-xl border-[1.5px] border-dashed border-gold px-5 py-2.5 text-[20px] font-extrabold tracking-wider text-gold">
            {r.code} <Copy className="size-4" />
          </button>
          <Button icon={Share2} onClick={() => (navigator.share ? navigator.share({ text: share }).catch(() => {}) : navigator.clipboard?.writeText(share).then(() => toast('Message copied', 'green')).catch(() => toast('Could not copy', 'red')))}>Share my code</Button>
        </div>
        <div className="flex flex-col gap-4 min-w-0">
          {!r.enabled ? <Note tone="orange">Refer and earn is paused right now. Your code still works; rewards are paid while it is on.</Note> : null}
          {r.canApplyCode ? (
            <Card className="p-4 flex flex-col gap-2">
              <p className="font-bold text-[14px]">Got a code from a friend?</p>
              <form onSubmit={apply} className="flex gap-2">
                <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={20} placeholder="e.g. VBRAHUL123" className="flex-1 min-w-0 h-11 rounded-xl border border-line-strong px-3 font-semibold outline-none focus:border-ink" aria-label="Friend's code" />
                <Button type="submit" variant="line" loading={busy} disabled={code.trim().length < 5}>Apply</Button>
              </form>
              <p className="text-[12px] text-muted">Only before your first paid service.</p>
            </Card>
          ) : null}
          <Card className="p-4 flex flex-col gap-2.5">
            <p className="font-bold text-[14px]">Your referrals</p>
            {r.friends.length === 0 ? <p className="text-[13px] text-muted">No friends have joined with your code yet.</p> : null}
            {r.friends.map((f, i) => (
              <BillRow key={i} label={f.name + (f.rewarded ? ' · first service done' : ' · joined')} value={f.rewarded ? '+' + inr(f.reward) : 'Waiting'} tone={f.rewarded ? 'green' : undefined} />
            ))}
          </Card>
        </div>
      </div>
    </div>
  )
}

/* ---------------- GST filing ---------------- */

const GST_STATUS = {
  draft: ['Draft', 'neutral'],
  requested: ['Requested', 'neutral'],
  in_review: ['In review', 'blue'],
  documents_needed: ['Documents needed', 'orange'],
  filed: ['Filed', 'green'],
  closed: ['Closed', 'neutral'],
  doc_replaced: ['Document replaced', 'blue'],
  doc_removed: ['Document removed', 'orange'],
  override: ['Admin override', 'orange'],
}

export function GstFilingPage({ meta, acct }) {
  const nav = useNavigate()
  const toast = useToast()
  const list = usePagedApi('/client/gst-filings', 20)
  const types = meta.gstReturnTypes?.length ? meta.gstReturnTypes : ['GSTR-1', 'GSTR-3B']
  const maxDocs = meta?.documentMaxCount ?? 15
  const [f, setF] = useState(() => ({
    returnType: types.includes('GSTR-3B') ? 'GSTR-3B' : types[0],
    gstin: '',
    businessName: '',
    period: '',
    contactPhone: acct?.user?.phone ?? '',
    contactEmail: acct?.user?.email ?? '',
    note: '',
  }))
  const [staged, setStaged] = useState({})
  const [extraFiles, setExtraFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const draftIdRef = useRef('')
  const uploadedFilesRef = useRef(new Set())
  useLive('user', { 'gst:update': list.reload, reconnect: list.reload })
  const isReg = f.returnType === 'New GST registration'
  const { items: gstDocs, loading: docsLoading, error: docsError, reload: reloadDocs } = useDynamicChecklist('gst', meta?.documentRequirements?.gst ?? [])
  const requiredDocs = isReg ? gstDocs.filter((d) => d.required) : []
  const missingReq = isReg ? requiredDocs.filter((d) => !staged[d.key]?.file) : []
  const stagedChecklistUploads = isReg ? gstDocs.filter((d) => staged[d.key]?.file) : []
  const totalUploads = isReg ? stagedChecklistUploads.length + extraFiles.length : 0
  const overLimit = isReg && totalUploads > maxDocs
  const contactOk = !isReg || (/^[6-9]\d{9}$/.test(f.contactPhone) && (!f.contactEmail.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.contactEmail.trim())))
  const ok = isReg
    ? f.businessName.trim().length >= 2 && contactOk && !docsLoading && !docsError && !overLimit && missingReq.length === 0
    : /^[0-9]{2}[A-Z0-9]{13}$/.test(f.gstin) && f.period.trim().length >= 3
  const submit = async (e) => {
    e.preventDefault()
    if (busy || !ok) return
    setBusy(true)
    try {
      let g = null
      if (!draftIdRef.current) {
        g = (
          await userApi('/client/gst-filings', {
            method: 'POST',
            body: {
              returnType: f.returnType,
              gstin: isReg ? '' : f.gstin,
              businessName: isReg ? f.businessName.trim() : '',
              period: isReg ? '' : f.period.trim(),
              contactPhone: isReg ? f.contactPhone : '',
              contactEmail: isReg ? f.contactEmail.trim() : '',
              note: f.note.trim(),
            },
          })
        ).data
        draftIdRef.current = g.id
      }
      const reqId = draftIdRef.current
      if (isReg) {
        const uploads = [
          ...stagedChecklistUploads.map((d) => ({
            token: 'k:' + d.key + ':' + staged[d.key].file.name + ':' + staged[d.key].file.size,
            file: staged[d.key].file,
            name: staged[d.key].label || d.name,
            requirementKey: d.key,
            replace: true,
          })),
          ...extraFiles.map((file, i) => ({
            token: 'x:' + i + ':' + file.name + ':' + file.size,
            file,
            name: file.name,
            requirementKey: '',
            replace: false,
          })),
        ]
        let uploadFailed = 0
        for (const u of uploads) {
          if (uploadedFilesRef.current.has(u.token)) continue
          try {
            const fd = uploadForm(u.file)
            fd.append('name', u.name)
            if (u.requirementKey) fd.append('requirementKey', u.requirementKey)
            if (u.replace) fd.append('replace', 'true')
            await userApi('/client/gst-filings/' + reqId + '/documents', { method: 'POST', body: fd })
            uploadedFilesRef.current.add(u.token)
          } catch {
            uploadFailed++
          }
        }
        if (uploadFailed > 0) {
          toast(uploadFailed + ' file(s) failed to upload. Please fix or retry before submitting.', 'orange')
          setBusy(false)
          list.reload()
          return
        }
        if (g?.status === 'draft' || requiredDocs.length > 0) {
          try {
            await userApi('/client/gst-filings/' + reqId + '/submit', { method: 'POST' })
          } catch (subErr) {
            if (subErr?.code !== 'ALREADY_SUBMITTED') throw subErr
          }
        }
      }
      draftIdRef.current = ''
      uploadedFilesRef.current.clear()
      nav('/app/gst/' + reqId)
    } catch (err) {
      toast(errText(err), 'red')
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-5 max-w-5xl">
      <PageHead title="GST filing" sub="Our team files your returns. You see the fee before we start and track every step here." />
      {list.loading && !list.data ? (
        <PageLoader />
      ) : list.error && !list.data?.length ? (
        <Note tone="orange">
          {list.error}{' '}
          <button type="button" onClick={list.reload} className="font-bold underline ml-1">
            Retry
          </button>
        </Note>
      ) : list.data?.length ? (
        <div className="flex flex-col gap-2.5">
          <p className="font-bold">Your requests</p>
          {list.error ? <Note tone="orange">{list.error}</Note> : null}
          {list.data.map((g) => (
            <Link key={g.id} to={'/app/gst/' + g.id} className="card p-4 flex flex-wrap items-center gap-2.5 sm:gap-3 hover:border-line-strong">
              <span className="flex-1 min-w-[180px]">
                <span className="block font-bold text-[14px]">{g.id} · {g.returnType}</span>
                <span className="block text-[12px] text-muted">{(g.gstin || g.businessName) + (g.period ? ' · ' + g.period : '')}</span>
              </span>
              {g.fee && g.fee.total > 0 && !g.paid && g.status !== 'closed' ? <Pill tone="gold">Pay {inr(g.fee.total)}</Pill> : null}
              {g.feeWaived && g.status !== 'closed' ? <Pill tone="green">Fee waived</Pill> : null}
              <Pill tone={GST_STATUS[g.status]?.[1] ?? 'neutral'}>{GST_STATUS[g.status]?.[0] ?? g.status}</Pill>
            </Link>
          ))}
          {list.meta && list.meta.page < list.meta.pages ? (
            <Button variant="line" size="sm" loading={list.loadingMore} onClick={list.loadMore} className="self-center">
              Load more
            </Button>
          ) : null}
        </div>
      ) : null}
      <form onSubmit={submit} className="card p-5 flex flex-col gap-4">
        <p className="font-bold">New request</p>
        <Select
          label="What do you need?"
          value={f.returnType}
          onChange={(e) => {
            draftIdRef.current = ''
            uploadedFilesRef.current.clear()
            setF({ ...f, returnType: e.target.value })
          }}
          options={types}
        />
        {isReg ? (
          <>
            <Field label="Business name" value={f.businessName} disabled={!!draftIdRef.current} onChange={(e) => setF({ ...f, businessName: e.target.value })} maxLength={120} />
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Contact mobile number" value={f.contactPhone} disabled={!!draftIdRef.current} onChange={(e) => setF({ ...f, contactPhone: e.target.value.replace(/\D/g, '') })} maxLength={10} placeholder="10-digit mobile" />
              <Field label="Contact email ID" type="email" value={f.contactEmail} disabled={!!draftIdRef.current} onChange={(e) => setF({ ...f, contactEmail: e.target.value })} maxLength={120} placeholder="Optional email" />
            </div>
          </>
        ) : (
          <>
            <Field label="GSTIN" value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '') })} maxLength={15} placeholder="15-character GSTIN" />
            <Field label="Return period" value={f.period} onChange={(e) => setF({ ...f, period: e.target.value })} maxLength={40} placeholder="e.g. October 2026" />
          </>
        )}
        <Field label="Anything we should know? (optional)" as="textarea" value={f.note} disabled={!!draftIdRef.current} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={1000} />
        {(() => {
          const base = meta.gstPricing?.fees?.[f.returnType]
          const pf = meta.gstPricing?.platformFee ?? 0
          const gstPct = Math.round((meta.rates?.gst ?? 0.18) * 10000) / 100
          if (base == null && pf <= 0) return null
          const estGst = base != null ? Math.round((base + pf) * (meta.rates?.gst ?? 0.18) * 100) / 100 : null
          const estTotal = base != null ? Math.round((base + pf + estGst) * 100) / 100 : null
          return (
            <div className="rounded-xl border border-line bg-surface-2/60 p-3.5 flex flex-col gap-1.5">
              <p className="text-[12px] font-bold text-text-2">Pricing for {f.returnType}</p>
              {base != null ? <BillRow label="Service charge" value={inr(base)} /> : <BillRow label="Service charge" value="Quoted after review" />}
              {pf > 0 ? <BillRow label="Platform charges" value={inr(pf)} /> : null}
              {estTotal != null ? (
                <>
                  <BillRow label={'GST ' + gstPct + '%'} value={inr(estGst)} />
                  <BillRow label="Estimated total" value={estTotal === 0 ? 'Waived (₹0)' : inr(estTotal)} strong />
                </>
              ) : null}
            </div>
          )
        })()}
        {isReg ? (
          <ChecklistStager
            items={gstDocs}
            loading={docsLoading}
            error={docsError}
            onRetry={reloadDocs}
            staged={staged}
            onStage={(k, val) => setStaged((prev) => ({ ...prev, [k]: val }))}
            extraFiles={extraFiles}
            onExtraAdd={(file) => setExtraFiles((prev) => [...prev, file])}
            onExtraRemove={(idx) => setExtraFiles((prev) => prev.filter((_, i) => i !== idx))}
            onInvalid={(msg) => toast(msg, 'red')}
            maxDocs={maxDocs}
          />
        ) : null}
        {overLimit ? (
          <Note tone="orange">You can upload at most {maxDocs} documents. Remove extra files to submit.</Note>
        ) : isReg && missingReq.length > 0 && !docsLoading ? (
          <p className="text-[12.5px] text-muted">Attach required documents ({missingReq.map((d) => d.name).join(', ')}) to submit.</p>
        ) : null}
        <Button type="submit" size="lg" loading={busy} disabled={!ok}>
          {draftIdRef.current ? 'Retry upload & submit' : 'Request GST filing'}
        </Button>
        {!isReg ? <p className="text-[12px] text-muted">You add your sales and purchase documents on the next screen.</p> : null}
      </form>
    </div>
  )
}

export function GstFilingDetailPage({ meta }) {
  const { id } = useParams()
  const toast = useToast()
  const { data: g, error, reload } = useApi('/client/gst-filings/' + id)
  const { pay, dialog } = useGatewayPay()
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [paying, setPaying] = useState(false)
  const [previewDoc, setPreviewDoc] = useState(null)
  const [typed, setTyped] = useState('')
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState('')
  const [preview, setPreview] = useState(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const canPreviewFee = !!(g && g.fee && g.fee.total > 0 && !g.paid && g.status !== 'closed' && g.status !== 'draft' && ((g.missingRequiredDocs?.length ?? 0) === 0 || !!g.docOverride))
  const feeTotalKey = g?.fee?.total ?? null
  useEffect(() => {
    if (!canPreviewFee) {
      setPreview(null)
      return
    }
    let live = true
    setPreviewBusy(true)
    userApi('/client/gst-filings/' + id + '/checkout' + (code ? '?code=' + encodeURIComponent(code) : ''))
      .then((j) => live && setPreview(j.data))
      .catch((e) => {
        if (!live) return
        if (code) {
          setCodeError(errText(e))
          setCode('')
        }
      })
      .finally(() => live && setPreviewBusy(false))
    return () => {
      live = false
    }
  }, [id, canPreviewFee, feeTotalKey, code])
  useLive('user', { 'gst:update': (p) => p.number === id && reload(), reconnect: reload })
  if (error) return <Failed error={error} onRetry={reload} />
  if (!g) return <PageLoader />
  const maxDocs = meta?.documentMaxCount ?? 15
  const uploadDoc = async (file, name, requirementKey = '', replaceDocId = '') => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) return toast('Choose a JPG, PNG or WebP photo up to 5 MB', 'red')
    setUploading(true)
    try {
      const fd = uploadForm(file)
      fd.append('name', name || file.name)
      if (requirementKey) fd.append('requirementKey', requirementKey)
      if (replaceDocId) fd.append('replaceDocId', replaceDocId)
      await userApi('/client/gst-filings/' + id + '/documents', { method: 'POST', body: fd })
      toast(replaceDocId ? 'Document replaced' : 'Document uploaded', 'green')
      reload()
    } catch (err) {
      toast(errText(err), 'red')
    } finally {
      setUploading(false)
    }
  }
  const deleteDoc = async (docId) => {
    setUploading(true)
    try {
      await userApi('/client/gst-filings/' + id + '/documents/' + docId, { method: 'DELETE' })
      toast('Document removed', 'green')
      reload()
    } catch (err) {
      toast(errText(err), 'red')
    } finally {
      setUploading(false)
    }
  }
  const submitDraft = async () => {
    setSubmitting(true)
    try {
      await userApi('/client/gst-filings/' + id + '/submit', { method: 'POST' })
      toast('Request submitted for review.', 'green')
      reload()
    } catch (err) {
      toast(errText(err), 'red')
    } finally {
      setSubmitting(false)
    }
  }
  const payFee = async () => {
    setPaying(true)
    try {
      const co = (await userApi('/client/gst-filings/' + id + '/checkout', { method: 'POST', body: code ? { code } : {} })).data
      await pay(co, { description: 'GST filing ' + id })
      toast('Paid. Our team starts the filing.', 'green')
      reload()
    } catch (err) {
      if (err.code !== 'CANCELLED') toast(errText(err), 'red')
    } finally {
      setPaying(false)
    }
  }
  const isDraft = g.status === 'draft'
  const closed = g.status === 'closed'
  const reviewed = !!(g.fee || g.paid || g.filedRef || ['in_review', 'documents_needed', 'filed'].includes(g.status))
  const filed = g.status === 'filed' || !!g.filedRef
  const gstSt = GST_STATUS[g.status] ?? [g.status, 'neutral']
  const missingCount = g.missingRequiredDocs?.length ?? 0
  const docsBlocked = missingCount > 0 && !g.docOverride
  const canDeleteDocs = !g.paid && !['filed', 'closed'].includes(g.status)
  const activeBill = preview?.bill ?? g.fee
  const activeOffer = preview?.offer ?? null
  return (
    <div className="flex flex-col gap-4 max-w-5xl">
      <PageHead back="/app/gst" title={g.id + ' · ' + g.returnType} sub={(g.gstin || g.businessName) + (g.period ? ' · ' + g.period : '')} right={<Pill tone={gstSt[1]}>{gstSt[0]}</Pill>} />
      {isDraft ? (
        <Card className="p-4 flex flex-col gap-3 border-orange/40 bg-orange/5">
          <p className="font-bold text-[14px]">Draft request — not submitted yet</p>
          <p className="text-[13px] text-text-2">
            {missingCount > 0
              ? 'Upload remaining required documents (' + g.missingRequiredDocs.map((m) => m.name).join(', ') + ') below to submit.'
              : 'All required documents are uploaded. Submit now so our team can review your request.'}
          </p>
          <Button size="md" loading={submitting} disabled={missingCount > 0} onClick={submitDraft} className="self-start">
            Submit request
          </Button>
        </Card>
      ) : null}
      {g.status === 'documents_needed' ? <Note tone="orange">Our team needs more documents. Add or replace them below, or check the chat.</Note> : null}
      {g.fee && g.fee.total > 0 && !g.paid && !closed && !isDraft ? (
        <Card className="p-5 flex flex-col gap-2.5 border-ink border-[1.5px]">
          <p className="font-bold">Service fee</p>
          <BillRow label="GST filing fee" value={inr(activeBill.fee)} />
          {(activeBill.platformFee ?? 0) > 0 ? <BillRow label="Platform charges" value={inr(activeBill.platformFee)} /> : null}
          {(activeBill.discount ?? 0) > 0 ? <BillRow label={'Offer' + (activeOffer?.code ? ' ' + activeOffer.code : '')} value={'−' + inr(activeBill.discount)} tone="green" /> : null}
          <BillRow label={'GST ' + activeBill.gstPercent + '%'} value={inr(activeBill.gst)} />
          <BillRow label="To pay" value={inr(activeBill.total)} strong />
          {!docsBlocked ? (
            <div className="pt-1">
              <CouponBox
                typed={typed}
                setTyped={(v) => (setTyped(v), setCodeError(''))}
                code={code}
                loading={previewBusy}
                onApply={(c) => (setCodeError(''), setCode(c))}
                onRemove={() => (setCode(''), setTyped(''), setCodeError(''))}
                error={codeError}
                offer={activeOffer}
                offersPath="/app/offers"
              />
            </div>
          ) : null}
          <Button size="lg" loading={paying} disabled={docsBlocked} onClick={payFee}>
            {activeBill.total === 0 ? 'Complete free with coupon' : 'Pay ' + inr(activeBill.total)}
          </Button>
          {docsBlocked ? <p className="text-[12px] text-red">Upload required documents before paying.</p> : null}
          {g.docOverride && missingCount > 0 ? <p className="text-[12px] text-muted">Document requirement overridden by team ({g.docOverride.reason}).</p> : null}
        </Card>
      ) : g.feeWaived && !closed ? (
        <Note tone="green">Fee waived — no payment required. Our team will proceed with your filing.</Note>
      ) : !g.fee && !closed && !isDraft ? (
        <Note tone="neutral">Awaiting admin fee quotation. We will notify you once the fee is set.</Note>
      ) : null}
      {g.filedRef ? <Note>Filed. Acknowledgement number (ARN): <b>{g.filedRef}</b></Note> : null}
      <Card className="p-5">
        <Timeline
          steps={[
            { title: isDraft ? 'Draft' : 'Requested', sub: when(g.createdAt), state: isDraft ? 'now' : 'done' },
            { title: 'Team review and fee', sub: g.feeWaived ? 'Fee waived (₹0)' : g.fee ? inr(g.fee.total) + (g.paid ? ' · paid ' + when(g.paidAt) : g.refunded ? ' · refunded' : ' · to pay') + ((g.fee.discount ?? 0) > 0 ? ' (' + inr(g.fee.discount) + ' off' + (g.offer?.code ? ' · ' + g.offer.code : '') + ')' : '') : 'Awaiting quotation', state: isDraft ? 'todo' : g.fee || g.status === 'in_review' || filed ? 'done' : closed ? 'todo' : 'now' },
            { title: 'Documents', sub: g.docs.length + ' added', state: isDraft ? 'todo' : g.status === 'documents_needed' ? 'now' : filed || g.paid ? 'done' : reviewed ? 'done' : 'todo' },
            { title: closed && !g.filedRef ? 'Closed' : 'Filed', sub: g.filedRef ? 'ARN ' + g.filedRef : closed ? (g.refunded ? 'Fee refunded' : 'Closed without filing') : undefined, state: filed ? 'done' : closed ? 'done' : g.paid || g.feeWaived ? 'now' : 'todo' },
          ]}
        />
      </Card>
      <ChecklistDetailCard
        g={g}
        docBasePath={'/client/gst-filings/' + id + '/documents'}
        emptyText="Add your sales and purchase invoices, bank statements or registration papers."
        uploading={uploading}
        onUpload={uploadDoc}
        onDelete={canDeleteDocs ? deleteDoc : null}
        previewDoc={previewDoc}
        setPreviewDoc={setPreviewDoc}
        maxDocs={maxDocs}
      />
      {g.ticket ? (
        <Link to={'/app/help/' + g.ticket} className="card p-4 flex items-center gap-3 hover:border-line-strong">
          <MessageCircle className="size-5 text-gold-text shrink-0" />
          <span className="flex-1 min-w-0 font-semibold text-[14px]">Chat with our GST team</span>
          <span className="text-[12px] text-muted shrink-0">{g.ticket}</span>
        </Link>
      ) : null}
      {dialog}
    </div>
  )
}

/* ---------------- invoices ---------------- */

const PURPOSE = { service: 'Legal service', membership: 'Membership', challan: 'e-Challan', gst: 'GST filing', itr: 'ITR filing' }

export function Invoices({ back = '/app/profile' }) {
  const toast = useToast()
  const { data, meta, error, loadingMore, loadMore, reload } = usePagedApi('/invoices', 25)
  if (error) return <Failed error={error} onRetry={reload} />
  if (!data) return <PageLoader />
  return (
    <div className="flex flex-col gap-3 max-w-5xl">
      <PageHead back={back} title="My invoices" sub="A GST invoice for every payment." />
      {data.length === 0 ? <EmptyState icon={Receipt} title="No invoices yet" /> : null}
      <div className="grid sm:grid-cols-2 gap-3">
        {data.map((x) => (
          <button key={x.payment} onClick={() => openInvoice(x.payment).catch((e) => toast(errText(e), 'red'))} className="card p-4 flex items-center gap-3 text-left hover:border-line-strong">
            <FileText className="size-5 text-gold-text shrink-0" />
            <span className="flex-1 min-w-0">
              <span className="block font-bold text-[14px] truncate">{x.invoiceNo}</span>
              <span className="block text-[12px] text-muted">{PURPOSE[x.purpose]} · {dateShort(new Date(x.paidAt).getTime())}{x.status === 'refunded' ? ' · refunded' : ''}</span>
            </span>
            <span className="font-bold tabular-nums shrink-0">{inr(x.total)}</span>
          </button>
        ))}
      </div>
      {meta && meta.page < meta.pages ? (
        <Button variant="line" size="sm" loading={loadingMore} onClick={loadMore} className="self-center">
          Load more
        </Button>
      ) : null}
    </div>
  )
}

