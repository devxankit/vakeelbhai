import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Download, ImagePlus, Plus, Search, Send, Trash2 } from 'lucide-react'
import { BillRow, Button, Card, Chip, Field, Modal, Note, PageLoader, Pill, Select, Table, Toggle, useConfirm, useToast } from '@/components/ui'
import SecureImage from '@/components/SecureImage'
import { adminApi, adminFileUrl, errText, publicApi, uploadForm } from '@/lib/api'
import { useLive } from '@/lib/live'
import { inr } from '@/lib/money'
import { dateShort, time } from '@/lib/format'
import { PageHead } from '../portal/common'
import { useAdmin, useAdminData } from './context'
import { ReasonModal } from './money'

/** Phase 4b/5 admin screens: offers and banners, GST filing, reports, content. */

const when = (d) => (d ? dateShort(new Date(d).getTime()) + ', ' + time(new Date(d).getTime()) : '—')
const dayInput = (d) => (d ? new Date(new Date(d).getTime() + 19800000).toISOString().slice(0, 10) : '')
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

function LoadError({ error, onRetry }) {
  return (
    <Card className="p-6 flex flex-col items-start gap-3">
      <p className="font-bold">Could not load this page</p>
      <p className="text-[14px] text-muted">{error}</p>
      <Button size="sm" variant="line" onClick={onRetry}>
        Try again
      </Button>
    </Card>
  )
}

/** Download a file from the admin API (CSV, PDF) with the login token. */
export async function adminDownload(path, name) {
  const url = await adminFileUrl(path)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

/* ================================================================== offers */

const OFFER_SCOPES = [
  { value: 'service', label: 'Legal Services' },
  { value: 'membership', label: 'Memberships' },
  { value: 'challan', label: 'e-Challan' },
  { value: 'gst', label: 'GST Filing' },
  { value: 'itr', label: 'ITR Filing' },
]
const SCOPE_LABEL = Object.fromEntries(OFFER_SCOPE_OPTIONS())
function OFFER_SCOPE_OPTIONS() {
  return OFFER_SCOPES.map((s) => [s.value, s.label])
}

const emptySubs = () => ({ service: [], membership: [], gst: [], itr: [] })
const blankOffer = () => ({ title: '', description: '', code: '', autoApply: false, kind: 'discount', valueType: 'percent', value: '10', max: '', minOrder: '0', scopes: ['service'], subcategories: emptySubs(), firstServiceOnly: false, startAt: dayInput(new Date()), endAt: dayInput(new Date(Date.now() + 30 * 86400000)), usageLimit: '', perUserLimit: '1', active: true })

function OfferForm({ open, initial, categories, plans, gstTypes, itrTypes, onClose, onSaved }) {
  const toast = useToast()
  const [f, setF] = useState(blankOffer())
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    if (!initial) {
      setF(blankOffer())
      return
    }
    const scopes = initial.scopes?.length ? initial.scopes : [initial.scope && initial.scope !== 'multi' ? initial.scope : 'service']
    const sub = {
      service: [...(initial.subcategories?.service ?? initial.categories ?? [])],
      membership: [...(initial.subcategories?.membership ?? [])],
      gst: [...(initial.subcategories?.gst ?? [])],
      itr: [...(initial.subcategories?.itr ?? [])],
    }
    setF({
      ...blankOffer(),
      ...initial,
      code: initial.code ?? '',
      value: String(initial.value),
      max: initial.max == null ? '' : String(initial.max),
      minOrder: String(initial.minOrder ?? 0),
      scopes,
      subcategories: sub,
      usageLimit: initial.usageLimit == null ? '' : String(initial.usageLimit),
      perUserLimit: String(initial.perUserLimit ?? 1),
      startAt: dayInput(initial.startAt),
      endAt: dayInput(initial.endAt),
    })
  }, [open, initial])
  if (!open) return null
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e })
  const onlyService = f.scopes.length === 1 && f.scopes[0] === 'service'
  const hasService = f.scopes.includes('service')
  const toggleScope = (sc) => {
    const next = f.scopes.includes(sc) ? f.scopes.filter((x) => x !== sc) : [...f.scopes, sc]
    const nextOnlyService = next.length === 1 && next[0] === 'service'
    const nextHasService = next.includes('service')
    setF({
      ...f,
      scopes: next,
      kind: nextOnlyService ? f.kind : 'discount',
      firstServiceOnly: nextHasService ? f.firstServiceOnly : false,
    })
  }
  const toggleSub = (sc, val) => {
    const cur = f.subcategories[sc] ?? []
    const next = cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val]
    setF({ ...f, subcategories: { ...f.subcategories, [sc]: next } })
  }
  const clearSub = (sc) => setF({ ...f, subcategories: { ...f.subcategories, [sc]: [] } })
  const save = async () => {
    if (f.title.trim().length < 3) {
      toast('Enter an offer title (at least 3 characters)', 'red')
      return
    }
    if (!f.scopes.length) {
      toast('Choose at least one main category', 'red')
      return
    }
    if (!f.startAt || !f.endAt) {
      toast('Choose start and end dates', 'red')
      return
    }
    if (f.endAt < f.startAt) {
      toast('End date must be after start date', 'red')
      return
    }
    const val = Number(f.value)
    if (!Number.isFinite(val) || val <= 0 || (f.valueType === 'percent' && val > 100)) {
      toast(f.valueType === 'percent' ? 'Percentage must be between 0.01 and 100' : 'Enter an amount greater than 0', 'red')
      return
    }
    const maxVal = f.valueType === 'percent' && f.max !== '' ? Number(f.max) : null
    if (maxVal != null && (!Number.isFinite(maxVal) || maxVal <= 0)) {
      toast('Maximum cap must be greater than 0', 'red')
      return
    }
    const minOrder = Number(f.minOrder || 0)
    if (!Number.isFinite(minOrder) || minOrder < 0) {
      toast('Minimum fee must be 0 or more', 'red')
      return
    }
    const usageLimit = f.usageLimit === '' ? null : Number(f.usageLimit)
    if (usageLimit != null && (!Number.isInteger(usageLimit) || usageLimit < 1)) {
      toast('Total uses must be a whole number of at least 1', 'red')
      return
    }
    const perUserLimit = Number(f.perUserLimit || 1)
    if (!Number.isInteger(perUserLimit) || perUserLimit < 1) {
      toast('Uses per user must be a whole number of at least 1', 'red')
      return
    }
    if (!f.code.trim() && !f.autoApply) {
      toast('Give a coupon code, or enable Apply automatically', 'red')
      return
    }
    setBusy(true)
    try {
      const body = {
        title: f.title.trim(),
        description: f.description.trim(),
        code: f.code.trim().toUpperCase(),
        autoApply: f.autoApply,
        kind: onlyService ? f.kind : 'discount',
        valueType: f.valueType,
        value: val,
        max: maxVal,
        minOrder,
        scope: f.scopes.length === 1 ? f.scopes[0] : 'multi',
        scopes: f.scopes,
        categories: hasService ? f.subcategories.service : [],
        subcategories: {
          service: f.scopes.includes('service') ? f.subcategories.service : [],
          membership: f.scopes.includes('membership') ? f.subcategories.membership : [],
          gst: f.scopes.includes('gst') ? f.subcategories.gst : [],
          itr: f.scopes.includes('itr') ? f.subcategories.itr : [],
        },
        firstServiceOnly: hasService ? f.firstServiceOnly : false,
        startAt: new Date(f.startAt + 'T00:00:00+05:30').toISOString(),
        endAt: new Date(f.endAt + 'T23:59:59+05:30').toISOString(),
        usageLimit,
        perUserLimit,
        active: f.active,
      }
      if (initial) await adminApi('/admin/offers/' + initial.id, { method: 'PUT', body })
      else await adminApi('/admin/offers', { method: 'POST', body })
      toast('Offer saved', 'green')
      onSaved()
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setBusy(false)
    }
  }
  const subSections = [
    { key: 'service', title: 'Legal Services subcategories', items: categories.map((c) => ({ id: c.key, label: c.name })) },
    { key: 'membership', title: 'Membership plans', items: plans.map((p) => ({ id: p.id, label: p.name })) },
    { key: 'gst', title: 'GST filing subcategories', items: gstTypes.map((t) => ({ id: t, label: t })) },
    { key: 'itr', title: 'ITR filing subcategories', items: itrTypes.map((t) => ({ id: t, label: t })) },
  ].filter((s) => f.scopes.includes(s.key) && s.items.length > 0)

  return (
    <Modal open wide onClose={() => !busy && onClose()} title={initial ? 'Edit offer' : 'New offer'} footer={<Button loading={busy} onClick={save}>Save offer</Button>}>
      <div className="flex flex-col gap-2">
        <p className="text-[13px] font-semibold text-text-2">Main categories (select one or more)</p>
        <div className="flex flex-wrap gap-2">
          {OFFER_SCOPES.map((s) => (
            <Chip key={s.value} active={f.scopes.includes(s.value)} onClick={() => toggleScope(s.value)}>
              {s.label}
            </Chip>
          ))}
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Title (shown to users)" value={f.title} onChange={set('title')} maxLength={80} placeholder="10% off your first consultation" />
        <Field label="Coupon code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} maxLength={20} placeholder="FIRST10" hint="Leave empty for an automatic offer" />
        <Field className="sm:col-span-2" label="Description (optional)" value={f.description} onChange={set('description')} maxLength={300} />
        <Select label="Type" value={onlyService ? f.kind : 'discount'} onChange={set('kind')} options={onlyService ? [{ value: 'discount', label: 'Discount at checkout' }, { value: 'cashback', label: 'Cashback to wallet after completion' }] : [{ value: 'discount', label: 'Discount at checkout (cashback is Legal Services only)' }]} />
        <Select label="Value is" value={f.valueType} onChange={set('valueType')} options={[{ value: 'percent', label: 'Percent of the fee' }, { value: 'flat', label: 'Fixed amount (₹)' }]} />
        <Field label={f.valueType === 'percent' ? 'Value (%)' : 'Value (₹)'} type="number" min={0.01} max={f.valueType === 'percent' ? 100 : undefined} step="0.01" value={f.value} onChange={set('value')} />
        {f.valueType === 'percent' ? <Field label="Maximum (₹)" type="number" min={0.01} step="0.01" value={f.max} onChange={set('max')} hint="Cap for percent offers. Empty = no cap" /> : null}
        <Field label="Minimum fee (₹)" type="number" min={0} value={f.minOrder} onChange={set('minOrder')} />
        <Field label="Starts" type="date" value={f.startAt} onChange={set('startAt')} />
        <Field label="Ends" type="date" value={f.endAt} onChange={set('endAt')} />
        <Field label="Total uses" type="number" min={1} value={f.usageLimit} onChange={set('usageLimit')} hint="Empty = unlimited" />
        <Field label="Uses per user" type="number" min={1} value={f.perUserLimit} onChange={set('perUserLimit')} />
      </div>
      {subSections.map((sec) => {
        const chosen = f.subcategories[sec.key] ?? []
        const allSelected = chosen.length === 0
        return (
          <div key={sec.key} className="flex flex-col gap-2 rounded-xl border border-hairline p-3 bg-surface/60">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-text-2">{sec.title}</p>
              <Chip active={allSelected} onClick={() => clearSub(sec.key)}>
                All subcategories
              </Chip>
            </div>
            <div className="flex flex-wrap gap-2">
              {sec.items.map((item) => (
                <Chip key={item.id} active={chosen.includes(item.id)} onClick={() => toggleSub(sec.key, item.id)}>
                  {item.label}
                </Chip>
              ))}
            </div>
          </div>
        )
      })}
      <div className="flex flex-wrap gap-6">
        <label className="flex items-center gap-2 text-[14px] font-semibold">
          <Toggle checked={f.autoApply} onChange={(v) => setF({ ...f, autoApply: v })} label="Apply automatically" /> Apply automatically
        </label>
        {hasService ? (
          <label className="flex items-center gap-2 text-[14px] font-semibold">
            <Toggle checked={f.firstServiceOnly} onChange={(v) => setF({ ...f, firstServiceOnly: v })} label="First paid service only" /> First paid service only
          </label>
        ) : null}
        <label className="flex items-center gap-2 text-[14px] font-semibold">
          <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Active" /> Active
        </label>
      </div>
      <Note tone="neutral">GST is calculated after the discount. For e-Challan, discounts apply only to legal and platform charges — government challan fines are never discounted.</Note>
    </Modal>
  )
}

export function OffersPage() {
  const { isSuper } = useAdmin()
  const [tab, setTab] = useState('offers')
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Offers and banners" sub="Coupons, automatic offers, cashback and the home-screen banners in the app and on the website." />
      <div className="flex gap-2">
        <Chip active={tab === 'offers'} onClick={() => setTab('offers')}>Offers</Chip>
        <Chip active={tab === 'banners'} onClick={() => setTab('banners')}>Banners</Chip>
      </div>
      {!isSuper ? <Note tone="neutral">Only a super admin can create or change offers and banners.</Note> : null}
      {tab === 'offers' ? <Offers /> : <Banners />}
    </div>
  )
}

function Pager({ meta, page, setPage }) {
  if (!meta || meta.pages <= 1) return null
  return (
    <div className="flex items-center justify-end gap-2">
      <span className="text-[13px] text-muted mr-2">
        Page {meta.page} of {meta.pages} · {meta.total} total
      </span>
      <Button size="sm" variant="line" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
      <Button size="sm" variant="line" disabled={page >= meta.pages} onClick={() => setPage(page + 1)}>Next</Button>
    </div>
  )
}

function Offers() {
  const { isSuper } = useAdmin()
  const [page, setPage] = useState(1)
  const { data, meta, error, loading, reload } = useAdminData('/admin/offers?limit=25&page=' + page)
  const cats = useAdminData('/admin/categories')
  const plans = useAdminData('/admin/plans')
  const [appMeta, setAppMeta] = useState(null)
  useEffect(() => {
    publicApi('/meta').then((j) => setAppMeta(j?.data ?? j)).catch(() => {})
  }, [])
  const catName = Object.fromEntries((cats.data ?? []).map((c) => [c.key, c.short || c.name]))
  const planName = Object.fromEntries((plans.data ?? []).map((p) => [p.id, p.name]))
  const [edit, setEdit] = useState(null)
  if (error) return <LoadError error={error} onRetry={reload} />
  if (loading && !data) return <PageLoader />
  const formatTarget = (o) => {
    const scopes = o.scopes?.length ? o.scopes : [o.scope === 'multi' ? 'service' : o.scope]
    const sub = o.subcategories ?? {}
    return scopes
      .map((sc) => {
        const lbl = SCOPE_LABEL[sc] ?? sc
        if (sc === 'service') {
          const list = sub.service?.length ? sub.service : o.categories ?? []
          return list.length ? lbl + ': ' + list.map((k) => catName[k] ?? k).join(', ') : lbl + ' (All)'
        }
        if (sc === 'membership') {
          const list = sub.membership ?? []
          return list.length ? lbl + ': ' + list.map((id) => planName[id] ?? id).join(', ') : lbl + ' (All)'
        }
        if (sc === 'gst' || sc === 'itr') {
          const list = sub[sc] ?? []
          return list.length ? lbl + ': ' + list.join(', ') : lbl + ' (All)'
        }
        return lbl
      })
      .join(' · ')
  }
  return (
    <>
      {isSuper ? <Button icon={Plus} className="self-start" onClick={() => setEdit('new')}>New offer</Button> : null}
      <Table
        head={['Offer', 'Code', 'Value', 'Applies to', 'Dates', 'Used', 'Given', 'Status']}
        empty="No offers yet"
        rowKey={(_r, i) => data[i].id}
        onRow={isSuper ? (_r, i) => setEdit(data[i]) : undefined}
        rows={data.map((o) => ({
          cells: [
            <span key="t" className="font-semibold whitespace-normal max-w-[220px] block">{o.title}</span>,
            o.code ? <span key="c" className="font-mono font-bold">{o.code}</span> : <Pill key="c" tone="blue">Automatic</Pill>,
            o.label,
            <span key="f" className="whitespace-normal max-w-[240px] block text-[12.5px]">{formatTarget(o)}</span>,
            <span key="d" className="text-[12.5px]">{dateShort(new Date(o.startAt).getTime())} – {dateShort(new Date(o.endAt).getTime())}</span>,
            o.usedCount + (o.usageLimit ? ' / ' + o.usageLimit : ''),
            inr(o.totalDiscount + o.totalCashback),
            <Pill key="s" tone={o.live ? 'green' : 'neutral'}>{o.live ? 'Live' : o.active ? 'Scheduled / ended' : 'Off'}</Pill>,
          ],
        }))}
      />
      <Pager meta={meta} page={page} setPage={setPage} />
      <OfferForm
        open={!!edit}
        initial={edit === 'new' ? null : edit}
        categories={cats.data ?? []}
        plans={plans.data ?? []}
        gstTypes={appMeta?.gstReturnTypes ?? []}
        itrTypes={appMeta?.itrConfig?.filingTypes ?? []}
        onClose={() => setEdit(null)}
        onSaved={() => (setEdit(null), reload())}
      />
    </>
  )
}

function BannerForm({ open, initial, categories, onClose, onSaved }) {
  const toast = useToast()
  const [f, setF] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setF(initial ? { ...initial, startAt: dayInput(initial.startAt), endAt: dayInput(initial.endAt) } : { title: '', sub: '', tag: '', link: { kind: 'offers', value: '' }, audience: 'client', startAt: '', endAt: '', active: true, order: 0 })
  }, [open, initial])
  if (!open || !f) return null
  const save = async () => {
    if (f.title.trim().length < 3) {
      toast('Enter a banner title (at least 3 characters)', 'red')
      return
    }
    if (f.link.kind === 'category' && !f.link.value.trim()) {
      toast('Choose which category the banner opens', 'red')
      return
    }
    if (f.startAt && f.endAt && f.endAt < f.startAt) {
      toast('End date must be after start date', 'red')
      return
    }
    const order = f.order === '' ? 0 : Number(f.order)
    if (!Number.isInteger(order) || order < 0 || order > 999) {
      toast('Order must be a whole number from 0 to 999', 'red')
      return
    }
    setBusy(true)
    try {
      const body = {
        title: f.title.trim(),
        sub: f.sub.trim(),
        tag: f.tag.trim(),
        link: { kind: f.link.kind, value: f.link.kind === 'category' ? f.link.value.trim() : '' },
        audience: f.audience,
        startAt: f.startAt ? new Date(f.startAt + 'T00:00:00+05:30').toISOString() : null,
        endAt: f.endAt ? new Date(f.endAt + 'T23:59:59+05:30').toISOString() : null,
        active: f.active,
        order,
      }
      if (initial) await adminApi('/admin/banners/' + initial.id, { method: 'PUT', body })
      else await adminApi('/admin/banners', { method: 'POST', body })
      toast('Banner saved', 'green')
      onSaved()
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open onClose={() => !busy && onClose()} title={initial ? 'Edit banner' : 'New banner'} footer={<Button loading={busy} onClick={save}>Save banner</Button>}>
      <Field label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={70} />
      <Field label="Line under the title" value={f.sub} onChange={(e) => setF({ ...f, sub: e.target.value })} maxLength={100} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tag" value={f.tag} onChange={(e) => setF({ ...f, tag: e.target.value })} maxLength={20} placeholder="New" />
        <Select label="Shown to" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })} options={[{ value: 'client', label: 'Clients' }, { value: 'advocate', label: 'Advocates' }, { value: 'all', label: 'Everyone' }]} />
        <Select
          label="Tap opens"
          value={f.link.kind}
          onChange={(e) => {
            const kind = e.target.value
            setF({ ...f, link: { kind, value: kind === 'category' ? f.link.value || categories[0]?.key || '' : '' } })
          }}
          options={[{ value: 'offers', label: 'Offers' }, { value: 'categories', label: 'Legal services' }, { value: 'category', label: 'One service' }, { value: 'challan', label: 'e-Challan' }, { value: 'gst', label: 'GST filing' }, { value: 'itr', label: 'ITR filing' }, { value: 'none', label: 'Nothing' }]}
        />
        {f.link.kind === 'category' ? (
          categories.length ? (
            <Select label="Category" value={f.link.value} onChange={(e) => setF({ ...f, link: { ...f.link, value: e.target.value } })} options={categories.map((c) => ({ value: c.key, label: c.name }))} />
          ) : (
            <Field label="Category key" value={f.link.value} onChange={(e) => setF({ ...f, link: { ...f.link, value: e.target.value } })} placeholder="criminal" />
          )
        ) : <span />}
        <Field label="Starts (optional)" type="date" value={f.startAt} onChange={(e) => setF({ ...f, startAt: e.target.value })} />
        <Field label="Ends (optional)" type="date" value={f.endAt} onChange={(e) => setF({ ...f, endAt: e.target.value })} />
        <Field label="Order" type="number" min={0} max={999} value={f.order} onChange={(e) => setF({ ...f, order: e.target.value })} />
        <label className="flex items-center gap-2 text-[14px] font-semibold self-end pb-3">
          <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Active" /> Active
        </label>
      </div>
    </Modal>
  )
}

function Banners() {
  const { isSuper } = useAdmin()
  const toast = useToast()
  const confirm = useConfirm()
  const [page, setPage] = useState(1)
  const [uploadingId, setUploadingId] = useState('')
  const [deletingId, setDeletingId] = useState('')
  const { data, meta, error, loading, reload } = useAdminData('/admin/banners?limit=20&page=' + page)
  const cats = useAdminData('/admin/categories')
  const [edit, setEdit] = useState(null)
  if (error) return <LoadError error={error} onRetry={reload} />
  if (loading && !data) return <PageLoader />
  const upload = async (b, e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) return toast('Choose a JPG, PNG or WebP photo up to 5 MB', 'red')
    setUploadingId(b.id)
    try {
      await adminApi('/admin/banners/' + b.id + '/image', { method: 'PUT', body: uploadForm(file) })
      toast('Banner image uploaded', 'green')
      reload()
    } catch (err) {
      toast(errText(err), 'red')
    } finally {
      setUploadingId('')
    }
  }
  const remove = async (b) => {
    if (deletingId) return
    if (!(await confirm({ title: 'Delete this banner?', body: '"' + b.title + '" is removed from the app and the website.', ok: 'Delete', danger: true }))) return
    setDeletingId(b.id)
    try {
      await adminApi('/admin/banners/' + b.id, { method: 'DELETE' })
      toast('Banner deleted', 'green')
      reload()
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setDeletingId('')
    }
  }
  return (
    <>
      {isSuper ? <Button icon={Plus} className="self-start" onClick={() => setEdit('new')}>New banner</Button> : null}
      <Note tone="neutral">A wide picture (about 1200 × 500) works best. Without a picture the app shows its standard artwork.</Note>
      <div className="grid md:grid-cols-2 gap-4">
        {data.length === 0 ? <p className="text-muted text-[14px]">No banners yet. Create one to show it on the home screen.</p> : null}
        {data.map((b) => (
          <Card key={b.id} className="overflow-hidden">
            <div className="relative h-36 bg-ink">
              {b.hasImage ? <img src={API_BASE + '/api/banners/' + b.id + '/image?v=' + b.imageVersion} alt="" className="absolute inset-0 size-full object-cover opacity-80" /> : null}
              <div className="relative p-4 text-white flex flex-col gap-1 max-w-[70%]">
                {b.tag ? <span className="self-start rounded bg-gold px-1.5 text-[11px] font-bold text-ink">{b.tag}</span> : null}
                <p className="font-serif font-bold text-[18px] leading-tight">{b.title}</p>
                <p className="text-[12px] text-on-ink">{b.sub}</p>
              </div>
            </div>
            <div className="p-3 flex flex-wrap items-center gap-2">
              <Pill tone={b.active ? 'green' : 'neutral'}>{b.active ? 'Active' : 'Off'}</Pill>
              <span className="text-[12px] text-muted">→ {b.link.kind} · {b.audience}</span>
              {isSuper ? (
                <span className="ml-auto flex gap-1">
                  <label className="grid size-9 place-items-center rounded-lg hover:bg-page cursor-pointer" aria-label="Upload picture">
                    <ImagePlus className={uploadingId === b.id ? 'size-4 animate-pulse text-gold-text' : 'size-4'} />
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploadingId === b.id} onChange={(e) => upload(b, e)} />
                  </label>
                  <Button size="sm" variant="line" onClick={() => setEdit(b)}>Edit</Button>
                  <button type="button" disabled={!!deletingId} onClick={() => remove(b)} className="grid size-9 place-items-center rounded-lg hover:bg-page text-red disabled:opacity-40 disabled:cursor-not-allowed" aria-label="Delete banner">
                    <Trash2 className="size-4" />
                  </button>
                </span>
              ) : null}
            </div>
          </Card>
        ))}
      </div>
      <Pager meta={meta} page={page} setPage={setPage} />
      <BannerForm open={!!edit} initial={edit === 'new' ? null : edit} categories={cats.data ?? []} onClose={() => setEdit(null)} onSaved={() => (setEdit(null), reload())} />
    </>
  )
}

/* ================================================================== GST filing */

const GST_STATUS = {
  draft: ['Draft', 'neutral'],
  requested: ['Requested', 'orange'],
  in_review: ['In review', 'blue'],
  documents_needed: ['Documents needed', 'orange'],
  filed: ['Filed', 'green'],
  closed: ['Closed', 'neutral'],
  doc_replaced: ['Document replaced', 'blue'],
  doc_removed: ['Document removed', 'orange'],
  override: ['Admin override', 'orange'],
}
const GST_EDIT_STATUS = ['requested', 'in_review', 'documents_needed', 'filed', 'closed']

export function GstFilings() {
  const nav = useNavigate()
  const [status, setStatus] = useState('open')
  const [search, setSearch] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  useEffect(() => {
    const t = setTimeout(() => {
      if (search !== q) {
        setQ(search)
        setPage(1)
      }
    }, 300)
    return () => clearTimeout(t)
  }, [search, q])
  const { data, meta, error, loading, reload } = useAdminData('/admin/gst-filings?status=' + status + '&page=' + page + (q.trim() ? '&q=' + encodeURIComponent(q.trim()) : ''))
  useLive('admin', { 'gst:update': reload, reconnect: reload })
  if (error) return <LoadError error={error} onRetry={reload} />
  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title="GST filing"
        sub="Requests from clients. Set the fee, ask for documents, file, and record the ARN. The client chats with you on the linked help-desk ticket."
        right={
          <label className="flex items-center gap-2 h-11 px-3 rounded-xl border border-line-strong bg-white w-full sm:w-64 focus-within:border-ink">
            <Search className="size-4 text-muted" />
            <input value={search} maxLength={40} onChange={(e) => setSearch(e.target.value)} placeholder="Request no., client, business or GSTIN" className="flex-1 bg-transparent outline-none text-[14px]" aria-label="Search GST filings" />
          </label>
        }
      />
      <div className="flex flex-wrap gap-2">
        {[['open', 'Open'], ['requested', 'New'], ['in_review', 'In review'], ['documents_needed', 'Documents needed'], ['filed', 'Filed'], ['closed', 'Closed'], ['draft', 'Drafts'], ['all', 'All']].map(([k, l]) => (
          <Chip key={k} active={status === k} onClick={() => (setStatus(k), setPage(1))}>{l}</Chip>
        ))}
      </div>
      {loading && !data ? (
        <PageLoader />
      ) : (
        <Table
          head={['Request', 'Client', 'Return', 'GSTIN / business', 'Period', 'Fee', 'Status']}
          empty="No GST requests here"
          rowKey={(_r, i) => data[i].id}
          onRow={(_r, i) => nav('/admin/gst-filings/' + data[i].id)}
          rows={data.map((g) => ({
            cells: [
              <div key="n"><p className="font-bold">{g.id}</p><p className="text-[12px] text-muted">{when(g.createdAt)}</p></div>,
              g.client,
              g.returnType,
              g.gstin || g.businessName || '—',
              g.period || '—',
              g.feeWaived ? 'Waived (₹0)' : g.fee ? inr(g.fee.total) + (g.paid ? ' · paid' : g.refunded ? ' · refunded' : ' · unpaid') : 'Not set',
              <Pill key="s" tone={GST_STATUS[g.status]?.[1] ?? 'neutral'}>{GST_STATUS[g.status]?.[0] ?? g.status}</Pill>,
            ],
          }))}
        />
      )}
      {meta && meta.pages > 1 ? (
        <div className="flex items-center gap-2 justify-end">
          <span className="text-[13px] text-muted mr-2">
            Page {meta.page} of {meta.pages} · {meta.total} total
          </span>
          <Button size="sm" variant="line" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <Button size="sm" variant="line" disabled={page >= meta.pages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      ) : null}
    </div>
  )
}

export function GstFilingDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const toast = useToast()
  const { isSuper } = useAdmin()
  const { data: g, error, loading, reload } = useAdminData('/admin/gst-filings/' + id)
  const [f, setF] = useState({ status: 'in_review', fee: '', platformFee: '', filedRef: '', note: '', overrideMissingDocs: false, overrideReason: '' })
  const [busy, setBusy] = useState(false)
  const [refunding, setRefunding] = useState(false)
  const [previewDoc, setPreviewDoc] = useState(null)
  const syncedId = useRef('')
  useLive('admin', { 'gst:update': (p) => p.number === id && reload(), reconnect: reload })
  useEffect(() => {
    const syncKey = g ? `${g.id}:${g.status}:${g.fee?.fee ?? ''}:${g.fee?.platformFee ?? ''}` : ''
    if (g && syncedId.current !== syncKey) {
      syncedId.current = syncKey
      setF({ status: g.status === 'requested' ? 'in_review' : g.status === 'draft' ? 'closed' : g.status, fee: g.fee ? String(g.fee.fee) : '', platformFee: g.fee ? String(g.fee.platformFee ?? 0) : '', filedRef: g.filedRef ?? '', note: '', overrideMissingDocs: false, overrideReason: '' })
    }
  }, [g])
  if (error) return <LoadError error={error} onRetry={reload} />
  if (loading && !g) return <PageLoader />
  const save = async () => {
    const feeChanged = !g.paid && f.fee !== '' && Number(f.fee) !== g.fee?.fee
    const pfChanged = !g.paid && f.platformFee !== '' && Number(f.platformFee) !== (g.fee?.platformFee ?? 0)
    if (!g.fee && f.fee === '' && pfChanged) {
      toast('Set a service charge (can be 0) before setting a platform charge', 'red')
      return
    }
    setBusy(true)
    try {
      const body = {
        status: f.status,
        ...(f.note.trim() ? { note: f.note.trim() } : {}),
        ...(f.filedRef.trim() && f.status === 'filed' ? { filedRef: f.filedRef.trim() } : {}),
        ...(feeChanged ? { fee: Number(f.fee) } : {}),
        ...(pfChanged ? { platformFee: Number(f.platformFee) } : {}),
        ...(f.overrideMissingDocs ? { overrideMissingDocs: true, overrideReason: f.overrideReason.trim() } : {}),
      }
      await adminApi('/admin/gst-filings/' + id + '/update', { method: 'POST', body })
      syncedId.current = ''
      toast('Updated. The client is notified.', 'green')
      reload()
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-5">
      <PageHead back="/admin/gst-filings" title={g.id + ' · ' + g.returnType} sub={g.client.name + ' · +91 ' + g.client.phone} right={g.ticket ? <Button variant="line" onClick={() => nav('/admin/support/' + g.ticket)}>Open chat ({g.ticket})</Button> : null} />
      <div className="grid lg:grid-cols-[1fr_340px] gap-5 items-start">
        <div className="flex flex-col gap-4">
          <Card className="p-5 flex flex-col gap-2">
            <BillRow label="Return" value={g.returnType} />
            {g.gstin ? <BillRow label="GSTIN" value={g.gstin} /> : null}
            {g.businessName ? <BillRow label="Business" value={g.businessName} /> : null}
            {g.period ? <BillRow label="Period" value={g.period} /> : null}
            {g.contactPhone ? <BillRow label="Contact mobile" value={'+91 ' + g.contactPhone} /> : null}
            {g.contactEmail ? <BillRow label="Contact email" value={g.contactEmail} /> : null}
            {g.note ? <p className="text-[14px] text-text-2 whitespace-pre-wrap mt-2">{g.note}</p> : null}
          </Card>
          <Card className="p-5 flex flex-col gap-3">
            <p className="font-bold">Documents ({g.docs.length})</p>
            {(g.docChecklist ?? []).length ? (
              <div className="flex flex-col gap-2.5">
                {g.docChecklist.map((c) => {
                  const files = g.docs.filter((d) => d.requirementKey === c.key)
                  return (
                    <div key={c.key} className="rounded-xl border border-line p-3 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[14px]">{c.name}</p>
                          {c.description ? <p className="text-[12px] text-muted">{c.description}</p> : null}
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <Pill tone={c.required ? 'orange' : 'neutral'}>{c.required ? 'Required' : 'Optional'}</Pill>
                          <Pill tone={files.length ? 'green' : 'neutral'}>{files.length ? files.length + ' uploaded' : 'Missing'}</Pill>
                        </div>
                      </div>
                      {files.length ? (
                        <div className="flex flex-wrap gap-2">
                          {files.map((d) => (
                            <button key={d.id} type="button" onClick={() => setPreviewDoc(d)} className="rounded-lg overflow-hidden border border-line hover:border-ink focus:outline-none">
                              <SecureImage load={adminFileUrl} path={'/admin/gst-filings/' + g.id + '/documents/' + d.id} alt={d.name || c.name} className="size-24 object-cover" />
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            ) : null}
            {(() => {
              const checklistKeys = new Set((g.docChecklist ?? []).map((c) => c.key))
              const restDocs = g.docs.filter((d) => !d.requirementKey || !checklistKeys.has(d.requirementKey))
              if (restDocs.length) {
                return (
                  <div className="flex flex-wrap gap-3">
                    {restDocs.map((d) => (
                      <button key={d.id} type="button" onClick={() => setPreviewDoc(d)} className="rounded-lg overflow-hidden border border-line hover:border-ink focus:outline-none">
                        <SecureImage load={adminFileUrl} path={'/admin/gst-filings/' + g.id + '/documents/' + d.id} alt={d.name || 'Document'} className="size-28 object-cover" />
                      </button>
                    ))}
                  </div>
                )
              }
              return !(g.docChecklist ?? []).length ? <p className="text-[13px] text-muted">No documents yet. Ask for them by setting "Documents needed".</p> : null
            })()}
            <Modal open={!!previewDoc} wide onClose={() => setPreviewDoc(null)} title={previewDoc?.name || 'GST document'}>
              {previewDoc ? <SecureImage load={adminFileUrl} path={'/admin/gst-filings/' + g.id + '/documents/' + previewDoc.id} alt={previewDoc.name || 'Document'} className="max-h-[75vh] w-auto mx-auto rounded-lg object-contain" /> : null}
            </Modal>
          </Card>
          <Card className="p-5">
            <p className="font-bold mb-3">History</p>
            {g.events.map((e, i) => (
              <p key={i} className="text-[13px] py-1.5 border-t border-line-soft first:border-0">
                <span className="font-semibold">{GST_STATUS[e.status]?.[0] ?? (e.status === 'paid' ? 'Paid' : e.status)}</span> · {when(e.at)} {e.note ? <span className="text-muted">· {e.note}</span> : null}
              </p>
            ))}
          </Card>
        </div>
        <div className="flex flex-col gap-4">
          <Card className="p-4 flex flex-col gap-3">
            <p className="text-[12px] font-semibold text-muted">Status</p>
            <Pill tone={GST_STATUS[g.status]?.[1] ?? 'neutral'}>{GST_STATUS[g.status]?.[0] ?? g.status}</Pill>
            {g.feeWaived ? (
              <BillRow label="Fee" value="Waived (₹0)" />
            ) : g.fee ? (
              <>
                <BillRow label="Service charge" value={inr(g.fee.fee)} />
                {(g.fee.platformFee ?? 0) > 0 ? <BillRow label="Platform charges" value={inr(g.fee.platformFee)} /> : null}
                {(g.fee.discount ?? 0) > 0 ? <BillRow label={'Offer' + (g.offer?.code ? ' ' + g.offer.code : '')} value={'−' + inr(g.fee.discount)} tone="green" /> : null}
                <BillRow label={'GST ' + g.fee.gstPercent + '%'} value={inr(g.fee.gst)} />
                <BillRow label="Total" value={inr(g.fee.total) + (g.paid ? ' · paid' : g.refunded ? ' · refunded' : ' · unpaid')} strong />
              </>
            ) : (
              <BillRow label="Fee" value="Not quoted yet" />
            )}
            {g.filedRef ? <BillRow label="ARN" value={g.filedRef} /> : null}
          </Card>
          {g.status !== 'closed' ? (
            <Card className="p-4 flex flex-col gap-3">
              <p className="font-bold">Update</p>
              {(g.status === 'draft' || (g.missingRequiredDocs?.length ?? 0) > 0) ? (
                <Note tone={g.docOverride ? 'neutral' : 'orange'}>
                  {g.docOverride
                    ? 'Document override active (' + g.docOverride.reason + '). Missing: ' + (g.missingRequiredDocs?.map((d) => d.name).join(', ') || 'draft')
                    : g.status === 'draft'
                      ? 'Draft request — waiting for client submission. Close abandoned drafts or use super-admin override.'
                      : 'Missing required documents: ' + g.missingRequiredDocs.map((d) => d.name).join(', ')}
                </Note>
              ) : null}
              <Select label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={GST_EDIT_STATUS.map((k) => ({ value: k, label: GST_STATUS[k][0] }))} />
              {!g.paid ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <Field label="Service charge (₹)" type="number" min={0} step="0.01" value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} hint="0 = waive" />
                  <Field label="Platform charge (₹)" type="number" min={0} step="0.01" value={f.platformFee} onChange={(e) => setF({ ...f, platformFee: e.target.value })} hint="Before GST" />
                </div>
              ) : null}
              {f.status === 'filed' ? <Field label="ARN (acknowledgement number)" value={f.filedRef} onChange={(e) => setF({ ...f, filedRef: e.target.value.toUpperCase() })} /> : null}
              {isSuper &&
              !g.docOverride &&
              ((g.status === 'draft' && f.status !== 'closed') || ((g.missingRequiredDocs?.length ?? 0) > 0 && (f.status === 'filed' || (f.status === 'in_review' && f.fee !== '')))) ? (
                <div className="rounded-xl border border-orange/40 bg-orange/5 p-3 flex flex-col gap-2">
                  <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer">
                    <input type="checkbox" checked={f.overrideMissingDocs} onChange={(e) => setF({ ...f, overrideMissingDocs: e.target.checked })} />
                    Override missing documents (super admin)
                  </label>
                  {f.overrideMissingDocs ? (
                    <Field
                      label="Override reason (audited)"
                      value={f.overrideReason}
                      onChange={(e) => setF({ ...f, overrideReason: e.target.value })}
                      maxLength={300}
                      placeholder="Mandatory reason (min 5 chars)"
                    />
                  ) : null}
                </div>
              ) : null}
              <Field label="Note to the client (optional)" as="textarea" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={500} />
              <Button loading={busy} onClick={save}>Save and notify the client</Button>
              {g.paid && isSuper ? <Button variant="danger" onClick={() => setRefunding(true)}>Refund the fee and close</Button> : null}
            </Card>
          ) : null}
        </div>
      </div>
      <ReasonModal
        open={refunding}
        title={'Refund ' + g.id}
        intro={g.fee ? inr(g.fee.total) + ' goes back to the client and the request closes.' : ''}
        action="Refund"
        danger
        onClose={() => setRefunding(false)}
        onSubmit={async (reason) => {
          await adminApi('/admin/gst-filings/' + id + '/refund', { method: 'POST', body: { reason } })
          setRefunding(false)
          reload()
        }}
      />
    </div>
  )
}

/* ================================================================== reports */

export function Reports() {
  const toast = useToast()
  const istNow = new Date(Date.now() + 19800000)
  const istDay = (d) => d.toISOString().slice(0, 10)
  const [from, setFrom] = useState(istDay(new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth() - 11, 1))))
  const [to, setTo] = useState(istDay(istNow))
  const [tab, setTab] = useState('summary')
  const [refPage, setRefPage] = useState(1)
  const validRange = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to)
  const safeFrom = validRange ? from : istDay(new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth() - 11, 1)))
  const safeTo = validRange ? to : istDay(istNow)
  const q = '?from=' + safeFrom + '&to=' + safeTo
  const { data, meta, error, loading, reload } = useAdminData(tab === 'summary' ? '/admin/reports/summary' + q : '/admin/referrals?limit=25&page=' + refPage)
  const dl = (kind) => adminDownload('/admin/reports/' + kind + '.csv' + q, 'vakeel-bhai-' + kind + '-' + safeFrom + '-to-' + safeTo + '.csv').catch((e) => toast(errText(e), 'red'))
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Reports" sub="Earnings, commission, GST and memberships by month (India time). CSV files open in Excel." />
      <div className="flex flex-wrap items-end gap-3">
        <Chip active={tab === 'summary'} onClick={() => setTab('summary')}>Monthly summary</Chip>
        <Chip active={tab === 'referrals'} onClick={() => (setTab('referrals'), setRefPage(1))}>Referrals</Chip>
        {tab === 'summary' ? (
          <>
            <Field label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="ml-auto" />
            <Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            <Button variant="line" icon={Download} onClick={() => dl('gst')}>GST summary CSV</Button>
            <Button variant="line" icon={Download} onClick={() => dl('payments')}>All payments CSV</Button>
          </>
        ) : null}
      </div>
      {error ? (
        <LoadError error={error} onRetry={reload} />
      ) : loading && !data ? (
        <PageLoader />
      ) : tab === 'summary' ? (
        <Table
          head={['Month', 'Collected', 'Service fees', 'Commission', 'Memberships', 'e-Challan charges', 'GST filing', 'ITR filing', 'Discounts', 'Cashback + referral', 'GST total', 'Refunds']}
          empty="No payments in this period"
          rowKey={(_r, i) => (data?.months?.[i]?.month ?? i)}
          rows={(Array.isArray(data?.months) ? data.months : []).map((m) => ({
            cells: [
              <span key="m" className="font-bold">{m.month}</span>,
              inr(m.services.collected + m.memberships.collected + m.challans.collected + m.gstFiling.collected + (m.itrFiling?.collected ?? 0)),
              m.services.count + ' · ' + inr(m.services.fees),
              inr(m.commission),
              m.memberships.count + ' · ' + inr(m.memberships.base),
              m.challans.count + ' · ' + inr(m.challans.charges),
              m.gstFiling.count + ' · ' + inr(m.gstFiling.fees),
              (m.itrFiling?.count ?? 0) + ' · ' + inr(m.itrFiling?.fees ?? 0),
              inr(m.services.discounts),
              inr(m.cashback + m.referralRewards),
              <span key="g" className="font-semibold">{inr(m.gstTotal)}</span>,
              m.refunds.count ? m.refunds.count + ' · ' + inr(m.refunds.amount) : '—',
            ],
          }))}
        />
      ) : (
        <>
          <Table
            head={['Referrer', 'Friend', 'Joined with code', 'Reward']}
            empty="No referrals yet"
            rowKey={(r, i) => (r.at ?? '') + '-' + i}
            rows={(Array.isArray(data) ? data : []).map((r) => ({ cells: [r.referrer, r.friend, when(r.at), r.rewarded ? inr(r.reward) : 'Waiting for first paid service'] }))}
          />
          <Pager meta={meta} page={refPage} setPage={setRefPage} />
        </>
      )}
      <Note tone="neutral">GST total = GST on service fees, memberships, e-Challan charges, GST filing fees and ITR filing fees, plus GST on the commission kept from advocates. The CA must confirm the treatment before filing.</Note>
    </div>
  )
}

/* ================================================================== content & broadcast */

function BroadcastCard({ ro }) {
  const toast = useToast()
  const confirm = useConfirm()
  const [busy, setBusy] = useState(false)
  const [b, setB] = useState({ audience: 'clients', title: '', body: '' })
  const send = async () => {
    if (!(await confirm({ title: 'Send this notification?', body: '"' + b.title + '" goes to all ' + b.audience + ' as an in-app and push notification. It cannot be taken back.', ok: 'Send' }))) return
    setBusy(true)
    try {
      const r = await adminApi('/admin/notifications/broadcast', { method: 'POST', body: b })
      toast('Sent to ' + r.data.sent + ' people', 'green')
      setB({ ...b, title: '', body: '' })
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="p-5 flex flex-col gap-4 max-w-3xl">
      <Select label="Send to" value={b.audience} disabled={ro} onChange={(e) => setB({ ...b, audience: e.target.value })} options={[{ value: 'clients', label: 'All clients' }, { value: 'advocates', label: 'All advocates' }, { value: 'all', label: 'Everyone' }]} />
      <Field label="Title" value={b.title} disabled={ro} onChange={(e) => setB({ ...b, title: e.target.value })} maxLength={120} />
      <Field as="textarea" label="Message" value={b.body} disabled={ro} onChange={(e) => setB({ ...b, body: e.target.value })} maxLength={400} />
      <Button icon={Send} disabled={ro || b.title.trim().length < 3 || b.body.trim().length < 5} loading={busy} onClick={send}>Send</Button>
    </Card>
  )
}

export function BroadcastNotificationPage() {
  const { isSuper } = useAdmin()
  const ro = !isSuper
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Send notification" sub="Send an in-app and push notification to all clients, all advocates, or everyone." />
      {ro ? <Note tone="neutral">Only a super admin can send broadcast notifications.</Note> : null}
      <BroadcastCard ro={ro} />
    </div>
  )
}

export function ContentPage() {
  const { isSuper } = useAdmin()
  const toast = useToast()
  const { data, error, loading, reload } = useAdminData('/admin/content')
  const [tab, setTab] = useState('faqs')
  const [faqs, setFaqs] = useState([])
  const [doc, setDoc] = useState({ title: '', text: '' })
  const [busy, setBusy] = useState(false)
  const syncedData = useRef(null)
  const docCache = useRef({})
  useEffect(() => {
    if (!data) return
    if (syncedData.current !== data) {
      syncedData.current = data
      setFaqs(data.faqs.map((x, idx) => ({ ...x, _k: idx + '-' + x.q.slice(0, 12) })))
    }
    if (tab !== 'faqs' && tab !== 'broadcast') {
      setDoc(docCache.current[tab] ?? { title: data[tab].title, text: data[tab].body.join('\n\n') })
    }
  }, [data, tab])
  if (error) return <LoadError error={error} onRetry={reload} />
  if (loading && !data) return <PageLoader />
  const ro = !isSuper
  const saveFaqs = async () => {
    if (faqs.some((x) => x.q.trim().length < 5 || x.a.trim().length < 5)) {
      toast('Each question and answer must be at least 5 characters', 'red')
      return
    }
    setBusy(true)
    try {
      await adminApi('/admin/content/faqs', { method: 'PUT', body: { faqs: faqs.map(({ q: fq, a, audience }) => ({ q: fq.trim(), a: a.trim(), audience })) } })
      toast('FAQs saved', 'green')
      reload()
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setBusy(false)
    }
  }
  const saveDoc = async () => {
    const title = doc.title.trim()
    const body = doc.text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    if (title.length < 3 || body.length === 0) {
      toast('Enter a title (at least 3 chars) and at least one paragraph', 'red')
      return
    }
    setBusy(true)
    try {
      await adminApi('/admin/content/' + tab, { method: 'PUT', body: { title, body } })
      delete docCache.current[tab]
      toast('Saved', 'green')
      reload()
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Content" sub="FAQs and legal pages shown in the app and on the website, and notifications to everyone." />
      <div className="flex flex-wrap gap-2">
          {[['faqs', 'FAQs'], ['terms', 'Terms'], ['privacy', 'Privacy'], ['refund', 'Refund policy'], ['broadcast', 'Send a notification']].map(([k, l]) => (
            <Chip
              key={k}
              active={tab === k}
              onClick={() => {
                if (tab !== 'faqs' && tab !== 'broadcast') docCache.current[tab] = doc
                setTab(k)
              }}>
              {l}
            </Chip>
          ))}
      </div>
      {ro ? <Note tone="neutral">Only a super admin can change content or send notifications.</Note> : null}
      {tab === 'faqs' ? (
        <Card className="p-5 flex flex-col gap-4">
          {data.faqsDraft ? <Note tone="gold">These are the draft FAQs. Saving makes them yours.</Note> : null}
          {faqs.map((x, i) => (
            <div key={x._k ?? i} className="grid gap-2 border-b border-line-soft pb-4">
              <div className="flex gap-2 items-end">
                <Field className="flex-1" label={'Question ' + (i + 1)} value={x.q} disabled={ro} onChange={(e) => setFaqs(faqs.map((y, k) => (k === i ? { ...y, q: e.target.value } : y)))} maxLength={200} />
                <Select label="Shown to" value={x.audience} disabled={ro} onChange={(e) => setFaqs(faqs.map((y, k) => (k === i ? { ...y, audience: e.target.value } : y)))} options={[{ value: 'all', label: 'Everyone' }, { value: 'client', label: 'Clients' }, { value: 'advocate', label: 'Advocates' }]} />
                {!ro ? <button type="button" onClick={() => setFaqs(faqs.filter((_, k) => k !== i))} className="grid size-11 place-items-center rounded-lg hover:bg-page text-red mb-0.5" aria-label="Remove"><Trash2 className="size-4" /></button> : null}
              </div>
              <Field as="textarea" label="Answer" value={x.a} disabled={ro} onChange={(e) => setFaqs(faqs.map((y, k) => (k === i ? { ...y, a: e.target.value } : y)))} maxLength={1500} />
            </div>
          ))}
          {!ro ? (
            <div className="flex gap-2">
              <Button variant="line" icon={Plus} onClick={() => setFaqs([...faqs, { _k: 'new-' + Date.now() + '-' + faqs.length, q: '', a: '', audience: 'all' }])}>Add question</Button>
              <Button loading={busy} onClick={saveFaqs}>Save FAQs</Button>
            </div>
          ) : null}
        </Card>
      ) : tab === 'broadcast' ? (
        <BroadcastCard ro={ro} />
      ) : (
        <Card className="p-5 flex flex-col gap-4">
          {data[tab].draft ? <Note tone="gold">This is draft text. Replace it with the final version from the client's lawyer.</Note> : <p className="text-[12.5px] text-muted">Last saved {when(data[tab].updatedAt)}</p>}
          <Field label="Title" value={doc.title} disabled={ro} onChange={(e) => setDoc({ ...doc, title: e.target.value })} maxLength={80} />
          <Field as="textarea" label="Text (leave an empty line between paragraphs)" value={doc.text} disabled={ro} onChange={(e) => setDoc({ ...doc, text: e.target.value })} className="[&_textarea]:min-h-[360px]" />
          {!ro ? <Button className="self-start" loading={busy} onClick={saveDoc}>Save</Button> : null}
        </Card>
      )}
    </div>
  )
}
