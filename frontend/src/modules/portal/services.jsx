import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Car, CircleCheck, Clock, Headset, Paperclip, Plus, Search, Send, ShieldCheck, Trash2, UserRound, X } from 'lucide-react'
import { BillRow, Button, Card, CheckBox, Chip, EmptyState, Field, Modal, Note, PageLoader, Pill, Select, Timeline, cx, useToast } from '@/components/ui'
import SecureImage from '@/components/SecureImage'
import { errText, uploadForm, userApi, userFileUrl } from '@/lib/api'
import { useLive } from '@/lib/live'
import { useGatewayPay } from '@/lib/pay'
import { inr } from '@/lib/money'
import { ago, dateShort, time } from '@/lib/format'
import { CouponBox, PageHead } from './common'

/**
 * Explore, e-Challan and help desk on the website. SAME FLOW AS THE APP
 * (mobile-app/src/screens/services.tsx and shared.tsx). Everything is on the real API.
 */

const when = (d) => (d ? dateShort(new Date(d).getTime()) + ', ' + time(new Date(d).getTime()) : '')

function usePagedApi(path, pageSize = 25) {
  const [s, setS] = useState({ data: null, meta: null, error: '', loading: true })
  const [loadingMore, setLoadingMore] = useState(false)
  const [n, setN] = useState(0)
  const pagesRef = useRef(1)
  useEffect(() => {
    pagesRef.current = 1
  }, [path])
  useEffect(() => {
    if (!path) return
    let live = true
    setS((x) => ({ ...x, loading: true, error: '' }))
    const sep = path.includes('?') ? '&' : '?'
    const fetchLimit = Math.min(100, pagesRef.current * pageSize)
    pagesRef.current = Math.max(1, Math.ceil(fetchLimit / pageSize))
    userApi(path + sep + 'limit=' + fetchLimit + '&page=1')
      .then((j) => live && setS({ data: j.data, meta: j.meta ?? null, error: '', loading: false }))
      .catch((e) => live && setS({ data: null, meta: null, error: errText(e), loading: false }))
    return () => {
      live = false
    }
  }, [path, pageSize, n])
  const loadMore = useCallback(() => {
    if (!path || !s.meta || s.meta.page >= s.meta.pages || loadingMore) return
    setLoadingMore(true)
    const sep = path.includes('?') ? '&' : '?'
    const nextPage = pagesRef.current + 1
    userApi(path + sep + 'limit=' + pageSize + '&page=' + nextPage)
      .then((j) => {
        pagesRef.current = Math.max(pagesRef.current, nextPage)
        setS((x) => {
          const cur = x.data ?? []
          const seen = new Set(cur.map((r) => r.id))
          return { ...x, data: [...cur, ...j.data.filter((r) => !seen.has(r.id))], meta: j.meta ?? null }
        })
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }, [path, pageSize, s.meta, loadingMore])
  return { ...s, loadingMore, loadMore, reload: useCallback(() => setN((x) => x + 1), []) }
}

/** Load one API path with loading and error state; reload() to refresh. */
function useApi(path) {
  const [s, setS] = useState({ data: null, meta: null, error: '', loading: true })
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!path) return
    let live = true
    setS((x) => ({ ...x, loading: true, error: '' }))
    userApi(path)
      .then((j) => live && setS({ data: j.data, meta: j.meta ?? null, error: '', loading: false }))
      .catch((e) => live && setS({ data: null, meta: null, error: errText(e), loading: false }))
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
      <Button size="sm" variant="line" onClick={onRetry}>
        Try again
      </Button>
    </Card>
  )
}

/* ================================================================== explore */

export function Explore({ meta }) {
  const [cat, setCat] = useState('')
  const [q, setQ] = useState('')
  const [typed, setTyped] = useState('')
  const [page, setPage] = useState(1)
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(typed.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [typed])
  const { data, meta: pgMeta, error, loading, reload } = useApi('/client/advocates?limit=24&page=' + page + (cat ? '&category=' + cat : '') + (q ? '&q=' + encodeURIComponent(q) : ''))
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Explore advocates" sub="Verified advocates on Vakeel Bhai. Our team matches you with the right one for your problem." />
      <label className="flex items-center gap-2 h-12 rounded-xl bg-surface-2 px-3 max-w-xl">
        <Search className="size-[18px] text-muted" />
        <input value={typed} maxLength={40} onChange={(e) => setTyped(e.target.value)} placeholder="Search by name" aria-label="Search advocates by name" className="flex-1 bg-transparent outline-none text-[14.5px]" />
        {typed ? (
          <button type="button" onClick={() => setTyped('')} aria-label="Clear search" className="grid size-8 place-items-center rounded-lg text-muted hover:text-ink">
            <X className="size-4" />
          </button>
        ) : null}
      </label>
      <div className="flex gap-2 overflow-x-auto thin-scroll pb-1">
        <Chip active={!cat} onClick={() => (setCat(''), setPage(1))}>
          All
        </Chip>
        {meta.categories.map((c) => (
          <Chip key={c.key} active={cat === c.key} onClick={() => (setCat(c.key), setPage(1))}>
            {c.short ?? c.name}
          </Chip>
        ))}
      </div>
      {error ? (
        <Failed error={error} onRetry={reload} />
      ) : loading && !data ? (
        <PageLoader />
      ) : data.length === 0 ? (
        <EmptyState icon={UserRound} title="No advocates found" sub={q || cat ? 'Try another name or practice area.' : 'Verified advocates appear here once they join.'} />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {data.map((a) => (
              <div key={a.id} className="card p-4 flex flex-col items-center text-center gap-2">
                {a.hasPhoto ? (
                  <SecureImage load={userFileUrl} path={'/client/advocates/' + a.id + '/photo'} alt="" className="size-[84px] rounded-full object-cover ring-2 ring-gold" />
                ) : (
                  <span className="grid size-[84px] place-items-center rounded-full bg-surface-2">
                    <UserRound className="size-9 text-muted" />
                  </span>
                )}
                <p className="font-bold text-[14.5px] leading-tight">{a.name}</p>
                <p className="text-[12.5px] text-muted leading-tight">{a.designation}</p>
              </div>
            ))}
          </div>
          {pgMeta && pgMeta.pages > 1 ? (
            <div className="flex items-center justify-end gap-2">
              <span className="text-[13px] text-muted mr-2">
                Page {pgMeta.page} of {pgMeta.pages} · {pgMeta.total} advocates
              </span>
              <Button size="sm" variant="line" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Button size="sm" variant="line" disabled={page >= pgMeta.pages} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          ) : null}
        </>
      )}
      <Card className="p-4 flex flex-wrap items-center gap-3 bg-ink text-white border-ink">
        <ShieldCheck className="size-6 text-gold" />
        <p className="flex-1 min-w-[220px] text-[13.5px]">Every advocate here is Bar Council verified. Tell us your problem and our team assigns one from your district.</p>
        <Link to="/app/new">
          <Button size="sm">Request an advocate</Button>
        </Link>
      </Card>
    </div>
  )
}

/* ================================================================== e-Challan */

const PLATE_RE = /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}|\d{2}BH\d{4}[A-Z]{1,2})$/
const plateOk = (p) => PLATE_RE.test(p.replace(/[\s.-]/g, '').toUpperCase())

const r2 = (n) => Math.round(n * 100) / 100
/** Preview only: the server calculates the real bill at checkout (same formula). */
function challanPreview(items, fee, platformFee, gstRate) {
  const challans = r2(items.reduce((a, c) => a + c.amount, 0))
  const charge = r2((fee ?? 0) * items.length)
  const platform = r2(platformFee ?? 0)
  const gst = r2((charge + platform) * gstRate)
  return { challans, charge, platform, gst, total: r2(challans + charge + platform + gst) }
}

const ORDER = {
  processing: { label: 'Paying to the department', tone: 'orange' },
  completed: { label: 'Paid to the department', tone: 'green' },
  refunded: { label: 'Refunded', tone: 'red' },
}

function AddVehicle({ apiBase = '/client', onAdded, onCancel, initialPlate = '' }) {
  const toast = useToast()
  const [plate, setPlate] = useState(initialPlate)
  const [busy, setBusy] = useState(false)
  const add = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      onAdded((await userApi(apiBase + '/vehicles', { method: 'POST', body: { plate } })).data)
    } catch (err) {
      toast(errText(err), 'red')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={add} className="card p-5 flex flex-col gap-4">
      <div>
        <p className="font-bold text-[16px]">Number plate</p>
        <input
          value={plate}
          onChange={(e) => setPlate(e.target.value.toUpperCase())}
          placeholder="MP 09 AB 1234"
          maxLength={15}
          aria-label="Number plate"
          autoFocus
          className="mt-2.5 h-14 w-full max-w-xs rounded-xl border-2 border-gold bg-white px-4 text-[20px] font-extrabold tracking-[2px] outline-none"
        />
        {plate && !plateOk(plate) ? <p className="text-[12px] text-orange mt-1.5">Enter the number as written on the plate, e.g. MP 09 AB 1234</p> : null}
      </div>
      <div className="flex gap-2">
        <Button type="submit" loading={busy} disabled={!plateOk(plate)} icon={Search}>
          Find challans
        </Button>
        {onCancel ? (
          <Button type="button" variant="line" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  )
}

export function Challan({ meta, apiBase = '/client', base = '/app/challan' }) {
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const initialPlate = (sp.get('plate') || '').toUpperCase().slice(0, 15)
  const toast = useToast()
  const { pay, dialog } = useGatewayPay()
  const vehicles = useApi(apiBase + '/vehicles')
  const [vid, setVid] = useState(null)
  const [adding, setAdding] = useState(!!initialPlate)
  const [tab, setTab] = useState('pending')
  const list = vehicles.data ?? []
  const v = list.find((x) => x.id === vid) ?? list[0]
  const challans = useApi(v && tab === 'pending' ? apiBase + '/vehicles/' + v.id + '/challans' : null)
  const orders = usePagedApi(tab === 'orders' ? apiBase + '/challans/orders' : null, 25)
  const [sel, setSel] = useState([])
  const [typed, setTyped] = useState('')
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState('')
  const [preview, setPreview] = useState(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [removingBusy, setRemovingBusy] = useState(false)
  useLive('user', { 'challan:update': () => (challans.reload(), orders.reload()) })
  useEffect(() => {
    setSel([])
    setPreview(null)
  }, [v?.id])

  const cfg = meta.challan ?? {}
  const due = (challans.data?.challans ?? []).filter((c) => c.state === 'due')
  const chosen = due.filter((c) => sel.includes(c.id))
  const chosenKey = chosen.map((c) => c.id).join(',')

  useEffect(() => {
    setCodeError('')
  }, [v?.id, chosenKey])

  useEffect(() => {
    if (!v?.id || !chosenKey || cfg.fee == null) {
      setPreview(null)
      return
    }
    let live = true
    setPreviewBusy(true)
    userApi(apiBase + '/challans/checkout?vehicleId=' + v.id + '&challans=' + encodeURIComponent(chosenKey) + (code ? '&code=' + encodeURIComponent(code) : ''))
      .then((j) => {
        if (!live) return
        setPreview(j.data)
      })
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
  }, [apiBase, v?.id, chosenKey, cfg.fee, code])

  if (vehicles.error) return <Failed error={vehicles.error} onRetry={vehicles.reload} />
  if (vehicles.loading && !vehicles.data) return <PageLoader />
  const fallbackBill = challanPreview(chosen, cfg.fee, cfg.platformFee, meta.rates.gst)
  const bill = preview?.bill ?? { ...fallbackBill, fee: fallbackBill.charge, platformFee: fallbackBill.platform, discount: 0 }
  const hours = cfg.payWithinHours ?? 24

  const checkout = async () => {
    setBusy(true)
    try {
      const co = (await userApi(apiBase + '/challans/checkout', { method: 'POST', body: { vehicleId: v.id, challans: chosen.map((c) => c.id), ...(code ? { code } : {}) } })).data
      await pay(co, { description: 'e-Challan ' + co.order.id })
      nav(base + '/orders/' + co.order.id)
    } catch (e) {
      if (e.code !== 'CANCELLED') toast(errText(e), 'red')
      challans.reload()
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setRemovingBusy(true)
    try {
      await userApi(apiBase + '/vehicles/' + v.id, { method: 'DELETE' })
      setRemoving(false)
      setVid(null)
      vehicles.reload()
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setRemovingBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 max-w-5xl">
      <PageHead title="e-Challan" sub={'Add your vehicle, see its challans and pay. We pay the traffic department for you within ' + hours + ' hours.'} />
      {!cfg.lookup ? <Note tone="orange">e-Challan lookup is not connected yet. It starts once the e-Challan provider is set up.</Note> : null}
      {list.length === 0 || adding ? (
        <AddVehicle
          apiBase={apiBase}
          initialPlate={initialPlate}
          onAdded={(x) => {
            setAdding(false)
            if (initialPlate) setSp({}, { replace: true })
            vehicles.reload()
            setVid(x.id)
            setTab('pending')
          }}
          onCancel={list.length ? () => (setAdding(false), initialPlate && setSp({}, { replace: true })) : null}
        />
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {list.map((x) => (
              <button key={x.id} onClick={() => (setVid(x.id), setTab('pending'))} className={cx('rounded-xl px-4 py-2.5 text-left border flex items-center gap-2.5', x.id === v.id ? 'bg-ink text-white border-ink' : 'bg-white border-line')}>
                <Car className={cx('size-5', x.id === v.id ? 'text-gold' : 'text-muted')} />
                <span className="font-extrabold tracking-wider text-[14px]">{x.number}</span>
              </button>
            ))}
            <Button variant="line" icon={Plus} className="h-auto" onClick={() => setAdding(true)}>
              Add vehicle
            </Button>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <Chip active={tab === 'pending'} onClick={() => setTab('pending')}>
              Challans
            </Chip>
            <Chip active={tab === 'orders'} onClick={() => setTab('orders')}>
              My payments
            </Chip>
            {tab === 'pending' ? (
              <button onClick={() => setRemoving(true)} className="ml-auto flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-red">
                <Trash2 className="size-4" /> Remove {v.number}
              </button>
            ) : null}
          </div>
          {tab === 'pending' ? (
            challans.error ? (
              <Failed error={challans.error} onRetry={challans.reload} />
            ) : challans.loading || !challans.data ? (
              <PageLoader />
            ) : challans.data.challans.length === 0 ? (
              <EmptyState icon={CircleCheck} title="No challans" sub="This vehicle has no pending challans." />
            ) : (
              <>
                {due.length > 1 ? (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[13px] font-semibold text-muted">{due.length} due challans</p>
                    <button
                      type="button"
                      onClick={() => setSel(sel.length === due.length ? [] : due.map((c) => c.id))}
                      className="text-[13px] font-bold text-gold-text hover:underline">
                      {sel.length === due.length ? 'Deselect all' : 'Select all (' + due.length + ')'}
                    </button>
                  </div>
                ) : null}
                {challans.data.challans.map((c) => {
                  const on = sel.includes(c.id)
                  const open = c.state === 'due'
                  const details = (
                    <>
                      {open ? <CheckBox checked={on} /> : <CircleCheck className={cx('size-[22px] shrink-0', c.state === 'paid' ? 'text-green' : 'text-orange')} />}
                      <span className="flex-1 flex flex-col gap-1">
                        <span className="flex justify-between gap-3 font-bold text-[14px]">
                          {c.offence} <span>{inr(c.amount)}</span>
                        </span>
                        <span className="text-[12px] text-muted">{c.place}</span>
                        <span className="text-[12px] text-muted">
                          {c.id} · {c.date}
                        </span>
                        {c.state === 'processing' ? (
                          <Pill tone="orange" className="self-start mt-1">
                            Paid · we are paying the department
                          </Pill>
                        ) : c.state === 'paid' ? (
                          <Pill tone="green" className="self-start mt-1">
                            Paid via Vakeel Bhai
                          </Pill>
                        ) : c.court ? (
                          <Pill tone="red" dot={false} className="self-start mt-1">
                            Sent to court
                          </Pill>
                        ) : null}
                      </span>
                    </>
                  )
                  return (
                    <div key={c.id} className={cx('card p-4 flex flex-col gap-2', on && 'border-ink border-[1.5px]', !open && 'opacity-80')}>
                      {open ? (
                        <button type="button" onClick={() => setSel(on ? sel.filter((x) => x !== c.id) : [...sel, c.id])} aria-pressed={on} className="flex gap-3 text-left">
                          {details}
                        </button>
                      ) : (
                        <div className="flex gap-3 text-left">{details}</div>
                      )}
                      {c.order ? (
                        <Link to={base + '/orders/' + c.order} className="pl-[34px] text-[12.5px] font-semibold text-gold-text self-start">
                          View receipt ›
                        </Link>
                      ) : null}
                    </div>
                  )
                })}
                {due.length && chosen.length ? (
                  <Card className="p-4 flex flex-col gap-2">
                    <div className="flex flex-col gap-1.5">
                      <BillRow label={'Challans (' + chosen.length + ')'} value={inr(bill.challans)} />
                      <BillRow label="Legal charges" value={cfg.fee == null ? '—' : inr(bill.fee ?? bill.charge)} />
                      {(bill.platformFee ?? bill.platform ?? 0) > 0 ? <BillRow label="Platform charges" value={inr(bill.platformFee ?? bill.platform)} /> : null}
                      {(bill.discount ?? 0) > 0 ? <BillRow label={'Offer' + (preview?.offer?.code ? ' ' + preview.offer.code : '')} value={'−' + inr(bill.discount)} tone="green" /> : null}
                      <BillRow label={'GST on charge (' + r2(meta.rates.gst * 100) + '%)'} value={cfg.fee == null ? '—' : inr(bill.gst)} />
                    </div>
                    {cfg.fee != null ? (
                      <div className="pt-2 mt-1 border-t border-line-soft">
                        <CouponBox
                          typed={typed}
                          setTyped={(v) => (setTyped(v), setCodeError(''))}
                          code={code}
                          loading={previewBusy}
                          onApply={(c) => (setCodeError(''), setCode(c))}
                          onRemove={() => (setCode(''), setTyped(''), setCodeError(''))}
                          error={codeError}
                          offer={preview?.offer}
                          offersPath={apiBase === '/advocate' ? '/advocate/offers' : '/app/offers'}
                        />
                      </div>
                    ) : null}
                    <Note tone="neutral">We pay the department within 24 hours. If it cannot be paid, we refund everything.</Note>
                  </Card>
                ) : null}
                {due.length ? (
                  <div className="card p-4 flex flex-col gap-3 sticky bottom-20 lg:bottom-4">
                    <div className="hidden lg:block">
                      {chosen.length ? (
                        <div className="flex flex-col gap-1.5 mb-2">
                          <BillRow label={'Challans (' + chosen.length + ')'} value={inr(bill.challans)} />
                          <BillRow label="Legal charges" value={cfg.fee == null ? '—' : inr(bill.fee ?? bill.charge)} />
                          {(bill.platformFee ?? bill.platform ?? 0) > 0 ? <BillRow label="Platform charges" value={inr(bill.platformFee ?? bill.platform)} /> : null}
                          {(bill.discount ?? 0) > 0 ? <BillRow label={'Offer' + (preview?.offer?.code ? ' ' + preview.offer.code : '')} value={'−' + inr(bill.discount)} tone="green" /> : null}
                          <BillRow label={'GST on charge (' + r2(meta.rates.gst * 100) + '%)'} value={cfg.fee == null ? '—' : inr(bill.gst)} />
                        </div>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-4">
                      <div>
                        <p className="text-[19px] font-extrabold">{cfg.fee == null ? '—' : inr(bill.total)}</p>
                        <p className="text-[12px] text-muted">
                          {chosen.length} of {due.length} selected
                        </p>
                      </div>
                      <Button className="flex-1" size="lg" disabled={!chosen.length || cfg.fee == null} loading={busy} onClick={checkout}>
                        Pay challans
                      </Button>
                    </div>
                    {cfg.fee == null ? (
                      <Note tone="orange">e-Challan payments open soon.</Note>
                    ) : (
                      <Note tone="gold" icon={Clock}>
                        You pay Vakeel Bhai now. We pay your challan to the traffic department within {hours} hours and send you the receipt.
                      </Note>
                    )}
                  </div>
                ) : null}
              </>
            )
          ) : orders.error ? (
            <Failed error={orders.error} onRetry={orders.reload} />
          ) : orders.loading && !orders.data ? (
            <PageLoader />
          ) : orders.data.length === 0 ? (
            <EmptyState icon={CircleCheck} title="No challan payments yet" />
          ) : (
            <>
              {orders.data.map((o) => (
                <Link key={o.id} to={base + '/orders/' + o.id} className="card p-4 flex items-center gap-3 hover:border-line-strong">
                  <span className="flex-1">
                    <span className="block font-bold text-[14px]">
                      {o.vehicle.number} · {o.items.length} challan{o.items.length === 1 ? '' : 's'}
                    </span>
                    <span className="block text-[12px] text-muted">
                      {o.id} · paid {when(o.paidAt)}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <span className="font-bold">{inr(o.amounts.total)}</span>
                    <Pill tone={ORDER[o.status]?.tone}>{ORDER[o.status]?.label ?? o.status}</Pill>
                  </span>
                </Link>
              ))}
              {orders.meta && orders.meta.page < orders.meta.pages ? (
                <Button variant="line" size="sm" loading={orders.loadingMore} onClick={orders.loadMore} className="self-center">
                  Load more
                </Button>
              ) : null}
            </>
          )}
        </>
      )}
      {dialog}
      <Modal
        open={removing}
        onClose={() => !removingBusy && setRemoving(false)}
        title={'Remove ' + (v?.number ?? '') + '?'}
        footer={
          <Button variant="danger" loading={removingBusy} onClick={remove}>
            Remove
          </Button>
        }>
        <p className="text-[14px] text-text-2">Your past payments and receipts stay in My payments. You can add the vehicle again any time.</p>
      </Modal>
    </div>
  )
}

/** After paying, and as the receipt: the order's steps (app: ChallanReceipt). */
export function ChallanOrder({ apiBase = '/client', base = '/app/challan', helpBase = '/app/help' }) {
  const { id } = useParams()
  const { data: o, error, loading, reload } = useApi(apiBase + '/challans/orders/' + id)
  useLive('user', { 'challan:update': (p) => p.number === id && reload() })
  if (error) return <Failed error={error} onRetry={reload} />
  if (loading && !o) return <PageLoader />
  const paid = !['awaiting_payment', 'cancelled'].includes(o.status)
  const steps = paid
    ? [
        { title: 'Payment received', sub: when(o.paidAt), state: 'done' },
        {
          title: o.status === 'refunded' ? 'Could not be paid to the department' : 'Paying the traffic department',
          sub: o.status === 'processing' ? 'Within ' + o.payWithinHours + ' hours · by ' + when(o.dueBy) : o.status === 'completed' ? 'Paid ' + when(o.completedAt) : o.note ?? '',
          state: o.status === 'processing' ? 'now' : 'done',
        },
        o.status === 'refunded'
          ? { title: 'Refunded in full', sub: 'Back to your original payment method. It can take 5 to 7 working days to show.', state: 'done' }
          : { title: 'Challan cleared', sub: o.departmentRef ? 'Department receipt no. ' + o.departmentRef : 'You get the department receipt here', state: o.status === 'completed' ? 'done' : 'todo' },
      ]
    : [{ title: o.status === 'cancelled' ? 'Payment cancelled' : 'Awaiting payment', sub: o.note || (o.status === 'cancelled' ? 'This order was not completed.' : 'Complete payment to process your challan.'), state: 'now' }]
  return (
    <div className="flex flex-col gap-4 max-w-5xl">
      <PageHead back={base} title={'e-Challan payment ' + o.id} sub={o.vehicle.number} />
      <Card className="p-6 flex flex-col items-center gap-1.5 text-center">
        {o.status === 'cancelled' ? (
          <Clock className="size-12 text-muted" />
        ) : o.status === 'awaiting_payment' ? (
          <Clock className="size-12 text-orange" />
        ) : (
          <CircleCheck className={cx('size-12', o.status === 'refunded' ? 'text-orange' : 'text-green')} />
        )}
        <p className="font-bold text-[18px]">
          {o.status === 'completed'
            ? 'Challan paid'
            : o.status === 'refunded'
              ? 'Refunded'
              : o.status === 'cancelled'
                ? 'Payment cancelled'
                : o.status === 'awaiting_payment'
                  ? 'Awaiting payment'
                  : 'Payment successful'}
        </p>
        <p className="text-[28px] font-extrabold">{inr(o.amounts.total)}</p>
        {o.status === 'processing' ? (
          <Note tone="gold" icon={Clock} className="mt-2 text-left">
            Your e-Challan will be paid to the traffic department within {o.payWithinHours} hours. We will notify you with the receipt.
          </Note>
        ) : null}
      </Card>
      <Card className="p-5">
        <Timeline steps={steps} />
      </Card>
      <Card className="p-5 flex flex-col gap-2.5">
        {o.items.map((c) => (
          <div key={c.id} className="flex flex-col">
            <BillRow label={c.offence} value={inr(c.amount)} />
            <span className="text-[12px] text-muted">
              {c.id} · {c.date}
            </span>
          </div>
        ))}
        <span className="h-px bg-line my-1" />
        <BillRow label="Legal charges" value={inr(o.amounts.fee)} />
        {(o.amounts.platformFee ?? 0) > 0 ? <BillRow label="Platform charges" value={inr(o.amounts.platformFee)} /> : null}
        {(o.amounts.discount ?? 0) > 0 ? <BillRow label={'Offer' + (o.offer?.code ? ' ' + o.offer.code : '')} value={'−' + inr(o.amounts.discount)} tone="green" /> : null}
        <BillRow label={'GST on charge (' + o.amounts.gstPercent + '%)'} value={inr(o.amounts.gst)} />
        <BillRow label="Total paid" value={inr(o.amounts.total)} strong />
      </Card>
      <Link to={helpBase + '/new?topic=echallan&ref=' + o.id} className="text-[13px] font-semibold text-gold-text self-start">
        Need help with this payment? Contact support ›
      </Link>
    </div>
  )
}

/* ================================================================== help desk */

export const TOPICS = [
  { value: 'payments', label: 'Payments' },
  { value: 'services', label: 'Legal services' },
  { value: 'membership', label: 'Membership' },
  { value: 'echallan', label: 'e-Challan' },
  { value: 'gst', label: 'GST filing' },
  { value: 'itr', label: 'ITR filing' },
  { value: 'account', label: 'My account' },
  { value: 'technical', label: 'Technical issue' },
  { value: 'other', label: 'Something else' },
]
const topicLabel = (k) => TOPICS.find((t) => t.value === k)?.label ?? k
const TICKET = { open: { label: 'Waiting for support', tone: 'orange' }, answered: { label: 'Support replied', tone: 'blue' }, closed: { label: 'Closed', tone: 'neutral' } }

/** base: '/app/help' (client) or '/advocate/help' (advocate). Advocates do not see the e-Challan topic. */
export function HelpDesk({ base, wa }) {
  const nav = useNavigate()
  const { data, meta, error, loading, loadingMore, loadMore, reload } = usePagedApi('/support/tickets', 25)
  useLive('user', { 'support:update': reload })
  if (error) return <Failed error={error} onRetry={reload} />
  return (
    <div className="flex flex-col gap-4 max-w-5xl">
      <PageHead title="Help desk" sub="Write to the Vakeel Bhai team. We reply here, usually within a few hours." right={<Button icon={Plus} onClick={() => nav(base + '/new')}>New ticket</Button>} />
      {loading && !data ? (
        <PageLoader />
      ) : data.length === 0 ? (
        <EmptyState icon={Headset} title="No tickets yet" sub="Questions about payments, your requests or your account? Our team is here to help." action="Contact support" onAction={() => nav(base + '/new')} />
      ) : (
        <>
          {data.map((t) => (
            <Link key={t.id} to={base + '/' + t.id} className="card p-4 flex flex-wrap items-center gap-2.5 sm:gap-3 hover:border-line-strong">
              {t.unread ? <span className="size-2.5 rounded-full bg-gold shrink-0" aria-label="New reply" /> : null}
              <span className="flex-1 min-w-0">
                <span className="block font-bold text-[14px] truncate">{t.subject}</span>
                <span className="block text-[12px] text-muted">
                  {t.id} · {topicLabel(t.topic)} · {ago(new Date(t.lastMessageAt).getTime())}
                </span>
              </span>
              <Pill tone={TICKET[t.status]?.tone}>{TICKET[t.status]?.label ?? t.status}</Pill>
            </Link>
          ))}
          {meta && meta.page < meta.pages ? (
            <Button variant="line" size="sm" loading={loadingMore} onClick={loadMore} className="self-center">
              Load more
            </Button>
          ) : null}
        </>
      )}
      {wa ? (
        <a href={'https://wa.me/' + wa} target="_blank" rel="noreferrer" className="text-[13px] font-semibold text-gold-text self-start">
          Prefer WhatsApp? Chat with us ›
        </a>
      ) : null}
    </div>
  )
}

export function NewTicket({ base, role }) {
  const nav = useNavigate()
  const toast = useToast()
  const [params] = useSearchParams()
  const topics = TOPICS.filter((t) => role === 'client' || (t.value !== 'gst' && t.value !== 'itr'))
  const [f, setF] = useState({ topic: topics.some((t) => t.value === params.get('topic')) ? params.get('topic') : 'payments', subject: '', message: '' })
  const ref = /^(VB|EC|HD|PAY|WD|GST|ITR)-[A-Z0-9]{3,20}$/.test(params.get('ref') ?? '') ? params.get('ref') : null
  const [busy, setBusy] = useState(false)
  const ok = f.subject.trim().length >= 3 && f.message.trim().length >= 5
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const t = (await userApi('/support/tickets', { method: 'POST', body: { topic: f.topic, subject: f.subject.trim(), message: f.message.trim(), ...(ref ? { ref } : {}) } })).data
      nav(base + '/' + t.id, { replace: true })
    } catch (err) {
      toast(errText(err), 'red')
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-4 max-w-3xl">
      <PageHead back={base} title="Contact support" sub="Tell us what happened. Please don't share OTPs or passwords." />
      <form onSubmit={submit} className="card p-5 flex flex-col gap-4">
        <Select label="Topic" value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} options={topics} />
        {ref ? <Note tone="neutral">About {ref}</Note> : null}
        <Field label="Subject" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} maxLength={120} placeholder="e.g. Payment not showing" />
        <Field label="Message" as="textarea" rows={5} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} maxLength={2000} placeholder="Describe the problem. Add request or payment numbers if you have them." />
        <Button type="submit" size="lg" loading={busy} disabled={!ok}>
          Send to support
        </Button>
      </form>
    </div>
  )
}

export function Ticket({ base }) {
  const { id } = useParams()
  const toast = useToast()
  const { data: t, error, loading, reload } = useApi('/support/tickets/' + id)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [closing, setClosing] = useState(false)
  const [preview, setPreview] = useState(null)
  const end = useRef(null)
  useLive('user', { 'support:update': (p) => p.number === id && reload(), reconnect: reload })
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [t?.messages?.length])
  if (error) return <Failed error={error} onRetry={reload} />
  if (loading && !t) return <PageLoader />
  const path = '/support/tickets/' + id
  const send = async () => {
    if (!text.trim() || sending) return
    setSending(true)
    try {
      await userApi(path + '/messages', { method: 'POST', body: { text: text.trim() } })
      setText('')
      reload()
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setSending(false)
    }
  }
  const sendImage = async (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size > 5 * 1024 * 1024) return toast('Choose a JPG, PNG or WebP photo up to 5 MB', 'red')
    setSending(true)
    try {
      await userApi(path + '/messages/image', { method: 'POST', body: uploadForm(f) })
      reload()
    } catch (err) {
      toast(errText(err), 'red')
    } finally {
      setSending(false)
    }
  }
  const close = async () => {
    setClosing(true)
    try {
      await userApi(path + '/close', { method: 'POST' })
      reload()
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setClosing(false)
    }
  }
  return (
    <div className="flex flex-col gap-4 max-w-5xl">
      <PageHead
        back={base}
        title={t.subject}
        sub={t.id + ' · ' + topicLabel(t.topic) + (t.ref ? ' · ' + t.ref : '')}
        right={
          t.status !== 'closed' ? (
            <Button variant="line" size="sm" loading={closing} onClick={close}>
              My problem is solved
            </Button>
          ) : null
        }
      />
      <div className="card overflow-hidden flex flex-col h-[460px] lg:h-[600px] max-h-[72vh] lg:max-h-[75vh]">
        <div className="px-4 py-2.5 border-b border-line flex items-center gap-2 bg-white">
          <Headset className="size-5 text-gold-text" />
          <span className="font-bold text-[14px] flex-1">Vakeel Bhai support</span>
          <Pill tone={TICKET[t.status].tone}>{TICKET[t.status].label}</Pill>
        </div>
        <div className="flex-1 overflow-y-auto thin-scroll bg-chat p-4 flex flex-col gap-2">
          {t.messages.map((m) => {
            if (m.from === 'system')
              return (
                <p key={m.id} className="self-center text-center max-w-[92%] rounded-full bg-[#E9E5DC] px-3 py-1.5 text-[12px] font-semibold text-[#5F5B53]">
                  {m.text}
                </p>
              )
            const mine = m.from === 'user'
            return (
              <div key={m.id} className={cx('max-w-[80%]', mine ? 'self-end' : 'self-start')}>
                {!mine ? <p className="text-[11px] font-semibold text-gold-text mb-0.5">{m.name}</p> : null}
                <div className={cx('text-[14px] leading-relaxed whitespace-pre-wrap break-words', m.kind === 'image' ? 'p-1' : 'px-3 py-2', mine ? 'bg-ink text-white rounded-2xl rounded-tr-md' : 'bg-white border border-line rounded-2xl rounded-tl-md')}>
                  {m.kind === 'image' ? (
                    <button type="button" onClick={() => setPreview(path + '/messages/' + m.id + '/file')} className="block rounded-[11px] overflow-hidden text-left hover:opacity-90" aria-label="View photo">
                      <SecureImage load={userFileUrl} path={path + '/messages/' + m.id + '/file'} alt="Photo" className="size-[200px] rounded-[11px] object-cover" />
                    </button>
                  ) : null}
                  {m.text}
                </div>
                <p className={cx('text-[10.5px] text-[#8A857A] mt-0.5', mine && 'text-right')}>{time(new Date(m.at).getTime())}</p>
              </div>
            )
          })}
          <div ref={end} />
        </div>
        <form
          className="border-t border-line p-3 flex items-end gap-2 bg-white"
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}>
          <label className="grid size-11 place-items-center rounded-xl hover:bg-chat cursor-pointer shrink-0" aria-label="Attach a photo">
            <Paperclip className="size-5" />
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={sendImage} disabled={sending} />
          </label>
          <textarea
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
            maxLength={2000}
            placeholder={t.status === 'closed' ? 'Write to reopen this ticket' : 'Type a message'}
            aria-label="Message"
            className="flex-1 min-h-11 max-h-32 resize-none rounded-[22px] border border-line-strong px-4 py-2.5 text-[14px] outline-none focus:border-ink"
          />
          <button type="submit" disabled={!text.trim() || sending} aria-label="Send" className="grid size-11 place-items-center rounded-full bg-ink text-gold disabled:bg-surface-2 disabled:text-faint shrink-0">
            <Send className="size-5" />
          </button>
        </form>
      </div>
      <Modal open={!!preview} onClose={() => setPreview(null)} title="Photo">
        {preview ? <SecureImage load={userFileUrl} path={preview} alt="Photo preview" className="w-full max-h-[75vh] object-contain rounded-lg" /> : null}
      </Modal>
    </div>
  )
}
