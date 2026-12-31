import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowDown, ArrowUp, FolderTree, Pencil, Plus } from 'lucide-react'
import { Button, Card, Drawer, Dropdown, EmptyState, Field, Modal, Note, PageLoader, PasswordField, Pill, Select, Stat, Table, Toggle, cx, useToast } from '@/components/ui'
import { adminApi, adminSession, errText } from '@/lib/api'
import { DISTRICTS as INDIA_DISTRICTS, STATES as INDIA_STATES } from '@/lib/catalog'
import { inr } from '@/lib/money'
import { ago, dateShort, time } from '@/lib/format'
import { PageHead } from '../portal/common'
import { useAdmin, useAdminData } from './context'

/* ---------------- shared bits ---------------- */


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

function Section({ title, sub, children }) {
  return (
    <Card className="p-5 flex flex-col gap-4">
      <div>
        <h2 className="text-[16px] font-bold">{title}</h2>
        {sub ? <p className="text-[13px] text-muted mt-0.5">{sub}</p> : null}
      </div>
      {children}
    </Card>
  )
}

/** Number input that keeps what the admin typed; '' means "not set". */
const numOrNull = (v) => (v === '' || v == null ? null : Number(v))

/* ---------------- dashboard ---------------- */

export function Dashboard() {
  const nav = useNavigate()
  const { data, error, loading, reload } = useAdminData('/admin/dashboard')
  if (loading && !data) return <PageLoader />
  if (error) return <LoadError error={error} onRetry={reload} />
  const v = data.verification
  const m = data.money
  const q = data.requests
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Dashboard" sub="Live figures from the database" />
      {v.pending ? (
        <Note tone="gold">
          {v.pending} advocate{v.pending === 1 ? ' is' : 's are'} waiting for verification.{' '}
          <button onClick={() => nav('/admin/advocates')} className="font-bold underline">
            Review now
          </button>
        </Note>
      ) : null}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Clients" value={data.clients.total} sub={data.clients.last30Days + ' joined in the last 30 days'} onClick={() => nav('/admin/clients')} />
        <Stat label="Advocates" value={data.advocates.total} sub={data.advocates.last30Days + ' joined in the last 30 days'} onClick={() => nav('/admin/advocates')} />
        <Stat label="Pending verification" value={v.pending} sub={v.reupload + ' waiting for retakes'} onClick={() => nav('/admin/advocates')} />
        <Stat label="Verified advocates" value={v.approved} sub={v.rejected + ' rejected'} />
        <Stat label="Blocked accounts" value={data.clients.blocked + data.advocates.blocked} sub={data.clients.blocked + ' clients · ' + data.advocates.blocked + ' advocates'} />
        <Stat label="Active categories" value={data.activeCategories} onClick={() => nav('/admin/categories')} />
      </div>
      {q.unassigned || q.disputed || m.paymentsNeedingAttention || m.withdrawalsPending.count || data.support?.open || data.challans?.processing || data.gstFilings?.open || data.itrFilings?.open ? (
        <div className="flex flex-col gap-2">
          {q.unassigned ? (
            <Note tone="gold">
              {q.unassigned} request{q.unassigned === 1 ? '' : 's'} waiting for an advocate.{' '}
              <button onClick={() => nav('/admin/requests')} className="font-bold underline">
                Assign
              </button>
            </Note>
          ) : null}
          {q.disputed ? (
            <Note tone="orange">
              {q.disputed} open dispute{q.disputed === 1 ? '' : 's'}.{' '}
              <button onClick={() => nav('/admin/requests')} className="font-bold underline">
                Review
              </button>
            </Note>
          ) : null}
          {m.withdrawalsPending.count ? (
            <Note tone="gold">
              {m.withdrawalsPending.count} withdrawal{m.withdrawalsPending.count === 1 ? '' : 's'} to pay ({inr(m.withdrawalsPending.amount)}).{' '}
              <button onClick={() => nav('/admin/withdrawals')} className="font-bold underline">
                Open
              </button>
            </Note>
          ) : null}
          {data.gstFilings?.open ? (
            <Note tone="gold">
              {data.gstFilings.open} GST filing request{data.gstFilings.open === 1 ? '' : 's'} open.{' '}
              <button onClick={() => nav('/admin/gst-filings')} className="font-bold underline">
                Open
              </button>
            </Note>
          ) : null}
          {data.itrFilings?.open ? (
            <Note tone="gold">
              {data.itrFilings.open} ITR filing application{data.itrFilings.open === 1 ? '' : 's'} open.{' '}
              <button onClick={() => nav('/admin/itr-filings')} className="font-bold underline">
                Open
              </button>
            </Note>
          ) : null}
          {data.support?.open ? (
            <Note tone="gold">
              {data.support.open} help desk ticket{data.support.open === 1 ? '' : 's'} waiting for a reply.{' '}
              <button onClick={() => nav('/admin/support')} className="font-bold underline">
                Reply
              </button>
            </Note>
          ) : null}
          {data.challans?.processing ? (
            <Note tone={data.challans.overdue ? 'orange' : 'gold'}>
              {data.challans.processing} e-Challan order{data.challans.processing === 1 ? '' : 's'} to pay to the department{data.challans.overdue ? ' (' + data.challans.overdue + ' overdue)' : ''}.{' '}
              <button onClick={() => nav('/admin/challans')} className="font-bold underline">
                Open
              </button>
            </Note>
          ) : null}
          {m.paymentsNeedingAttention ? (
            <Note tone="orange">
              {m.paymentsNeedingAttention} payment{m.paymentsNeedingAttention === 1 ? ' needs' : 's need'} attention.{' '}
              <button onClick={() => nav('/admin/payments')} className="font-bold underline">
                Open
              </button>
            </Note>
          ) : null}
        </div>
      ) : null}
      <h2 className="text-[16px] font-bold mt-2">Money</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Collected this month" value={inr(m.thisMonth.collected)} sub={inr(m.allTime.collected) + ' all time'} onClick={() => nav('/admin/payments')} />
        <Stat label="Commission this month" value={inr(m.thisMonth.commission)} sub={inr(m.allTime.commission) + ' all time'} />
        <Stat label="GST this month" value={inr(m.thisMonth.gst)} sub="On fees, memberships and commission" />
        <Stat label="Memberships this month" value={inr(m.thisMonth.memberships)} sub={inr(m.allTime.memberships) + ' all time'} />
      </div>
      <h2 className="text-[16px] font-bold mt-2">Requests</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Waiting for an advocate" value={q.unassigned + q.waiting} sub={q.waiting + ' assigned, not answered'} onClick={() => nav('/admin/requests')} />
        <Stat label="Active" value={q.active} onClick={() => nav('/admin/requests')} />
        <Stat label="Disputed" value={q.disputed} />
        <Stat label="Completed" value={q.completed} />
      </div>
    </div>
  )
}

/* ---------------- categories ---------------- */

const blankCategory = { key: '', name: '', short: '', covers: '', description: '', typicalDocs: '', gstOnService: true, active: true, commissionPercent: '' }

export function Categories() {
  const { isSuper } = useAdmin()
  const toast = useToast()
  const { data, error, loading, reload, setData } = useAdminData('/admin/categories')
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)

  const move = async (i, dir) => {
    const ids = data.map((c) => c.id)
    const j = i + dir
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    setBusy(true)
    try {
      setData((await adminApi('/admin/categories/order', { method: 'PUT', body: { ids } })).data)
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setBusy(false)
    }
  }

  const toggle = async (c) => {
    try {
      const j = await adminApi('/admin/categories/' + c.id, { method: 'PATCH', body: { active: !c.active } })
      setData(data.map((x) => (x.id === c.id ? j.data : x)))
      toast(j.data.active ? c.name + ' is visible to clients' : c.name + ' is hidden from clients', 'green')
    } catch (e) {
      toast(errText(e), 'red')
    }
  }

  if (loading && !data) return <PageLoader />
  if (error) return <LoadError error={error} onRetry={reload} />
  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title="Service categories"
        sub="What clients choose from. Hidden categories stay on old requests but cannot be picked for new ones."
        right={
          <Button icon={Plus} onClick={() => setEdit({ ...blankCategory })}>
            Add category
          </Button>
        }
      />
      {data.length === 0 ? (
        <Card>
          <EmptyState icon={FolderTree} title="No categories yet" sub="Run `npm run seed:categories` in backend/ to add the seven from the SOW, or add one here." />
        </Card>
      ) : (
        <Table
          head={['Order', 'Category', 'GST on fee', 'Commission', 'Visible', '']}
          rowKey={(_r, i) => data[i].id}
          rows={data.map((c, i) => ({
            cells: [
              <div key="o" className="flex gap-1">
                <button type="button" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={'Move ' + c.name + ' up'} className="grid size-8 place-items-center rounded-lg border border-line disabled:opacity-30">
                  <ArrowUp className="size-4" />
                </button>
                <button type="button" disabled={busy || i === data.length - 1} onClick={() => move(i, 1)} aria-label={'Move ' + c.name + ' down'} className="grid size-8 place-items-center rounded-lg border border-line disabled:opacity-30">
                  <ArrowDown className="size-4" />
                </button>
              </div>,
              <div key={c.id}>
                <p className="font-bold">{c.name}</p>
                <p className="text-[12px] text-muted">
                  {c.key} · {c.short}
                </p>
              </div>,
              c.gstOnService ? <Pill tone="gold">Charged</Pill> : <Pill>Not charged</Pill>,
              c.commissionPercent == null ? <span className="text-muted">Default</span> : <span className="font-semibold">{c.commissionPercent}%</span>,
              <Toggle key="t" checked={c.active} onChange={() => toggle(c)} label={'Show ' + c.name} />,
              <Button key="e" size="sm" variant="line" icon={Pencil} onClick={() => setEdit({ ...c, typicalDocs: c.typicalDocs.join('\n'), commissionPercent: c.commissionPercent ?? '' })}>
                Edit
              </Button>,
            ],
          }))}
        />
      )}
      <CategoryDrawer
        value={edit}
        isSuper={isSuper}
        onClose={() => setEdit(null)}
        onSaved={(saved, isNew) => {
          setData(isNew ? [...data, saved] : data.map((x) => (x.id === saved.id ? saved : x)))
          setEdit(null)
          toast(isNew ? 'Category added' : 'Category saved', 'green')
        }}
      />
    </div>
  )
}

function CategoryDrawer({ value, isSuper, onClose, onSaved }) {
  const [f, setF] = useState(value)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    setF(value)
    setError('')
  }, [value])
  if (!value || !f) return null
  const isNew = !value.id
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e })

  const save = async () => {
    setBusy(true)
    setError('')
    const body = {
      name: f.name,
      short: f.short,
      covers: f.covers,
      description: f.description,
      typicalDocs: f.typicalDocs.split('\n').map((s) => s.trim()).filter(Boolean),
      gstOnService: f.gstOnService,
      active: f.active,
      ...(isSuper ? { commissionPercent: numOrNull(f.commissionPercent) } : {}),
      ...(isNew ? { key: f.key } : {}),
    }
    try {
      const j = await adminApi(isNew ? '/admin/categories' : '/admin/categories/' + value.id, { method: isNew ? 'POST' : 'PATCH', body })
      onSaved(j.data, isNew)
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open
      onClose={() => !busy && onClose()}
      title={isNew ? 'Add category' : 'Edit ' + value.name}
      footer={
        <>
          <Button variant="line" disabled={busy} onClick={onClose} className="flex-1">
            Cancel
          </Button>
          <Button onClick={save} loading={busy} disabled={f.name.trim().length < 2 || f.short.trim().length < 2 || (isNew && !/^[a-z][a-z0-9-]{1,39}$/.test(f.key))} className="flex-1">
            {isNew ? 'Add' : 'Save'}
          </Button>
        </>
      }>
      {isNew ? (
        <Field label="Key" value={f.key} onChange={(e) => setF({ ...f, key: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} hint="Permanent ID used by the apps, e.g. tax. Lowercase, cannot be changed later." />
      ) : (
        <p className="text-[13px] text-muted">
          Key: <span className="font-semibold text-text">{value.key}</span> (permanent)
        </p>
      )}
      <Field label="Name" value={f.name} onChange={set('name')} maxLength={60} placeholder="Criminal lawyer" />
      <Field label="Short name" value={f.short} onChange={set('short')} maxLength={30} hint="Used on tags and small tiles" />
      <Field label="What it covers" value={f.covers} onChange={set('covers')} maxLength={160} hint="One line under the name" />
      <Field label="Description" as="textarea" value={f.description} onChange={set('description')} maxLength={1000} />
      <Field label="Typical documents" as="textarea" value={f.typicalDocs} onChange={set('typicalDocs')} hint="One per line, shown to clients before they submit" />
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[14px] font-semibold">Charge GST on the client's fee</p>
          <p className="text-[12px] text-muted">To be confirmed by the client's CA for each category</p>
        </div>
        <Toggle checked={f.gstOnService} onChange={set('gstOnService')} label="GST on fee" />
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[14px] font-semibold">Visible to clients</p>
        <Toggle checked={f.active} onChange={set('active')} label="Visible" />
      </div>
      {isSuper ? (
        <Field label="Commission for this category (%)" type="number" min={0} max={100} step="0.01" value={f.commissionPercent} onChange={set('commissionPercent')} hint="Leave empty to use the global rate from Commission & settings" />
      ) : (
        <p className="text-[13px] text-muted">Commission: {f.commissionPercent === '' ? 'global rate' : f.commissionPercent + '%'}. Only a super admin can change it.</p>
      )}
      {error ? <Note tone="orange">{error}</Note> : null}
    </Drawer>
  )
}

/* ---------------- settings ---------------- */

const toForm = (s) => ({
  commissionPercent: String(s.commissionPercent),
  gstPercent: String(s.gstPercent),
  autoConfirmDays: String(s.autoConfirmDays),
  quoteValidityDays: String(s.quoteValidityDays),
  walletMaxUsePercent: s.walletMaxUsePercent == null ? '' : String(s.walletMaxUsePercent),
  supportWhatsApp: s.supportWhatsApp,
  minWithdrawal: s.minWithdrawal == null ? '' : String(s.minWithdrawal),
  challanFee: s.challanFee == null ? '' : String(s.challanFee),
  challanPlatformFee: String(s.challanPlatformFee ?? 0),
  challanPayHours: String(s.challanPayHours ?? 24),
  gstPlatformFee: String(s.gstPlatformFee ?? 0),
  gstFees: Object.fromEntries(Object.entries(s.gstFees ?? {}).map(([k, v]) => [k, v == null ? '' : String(v)])),
  itrPlatformFee: String(s.itrPlatformFee ?? 0),
  itrFees: Object.fromEntries(Object.entries(s.itrFees ?? {}).map(([k, v]) => [k, v == null ? '' : String(v)])),
  invLegalName: s.invoice?.legalName ?? '',
  invGstin: s.invoice?.gstin ?? '',
  invAddress: s.invoice?.address ?? '',
  invEmail: s.invoice?.email ?? '',
  districts: (s.districts ?? []).join('\n'),
  states: (s.states ?? []).join('\n'),
  courtLocations: (s.courtLocations ?? []).map((st) => ({
    state: st.state,
    highCourts: [...(st.highCourts ?? [])],
    districts: (st.districts ?? []).map((d) => ({ name: d.name, tehsils: [...(d.tehsils ?? [])] })),
  })),
  declineReasons: (s.declineReasons ?? []).join('\n'),
  withdrawalAmounts: (s.withdrawalAmounts ?? []).join(', '),
  refEnabled: s.referral.enabled,
  refType: s.referral.rewardType ?? '',
  refValue: s.referral.rewardValue == null ? '' : String(s.referral.rewardValue),
  refCap: s.referral.monthlyCap == null ? '' : String(s.referral.monthlyCap),
})

const normCourtLocations = (list) =>
  (list ?? [])
    .map((st) => ({
      state: (st.state ?? '').trim(),
      highCourts: [...new Set((st.highCourts ?? []).map((x) => x.trim()).filter(Boolean))],
      districts: (st.districts ?? [])
        .map((d) => ({
          name: (d.name ?? '').trim(),
          tehsils: [...new Set((d.tehsils ?? []).map((x) => x.trim()).filter(Boolean))],
        }))
        .filter((d) => d.name),
    }))
    .filter((st) => st.state)

function CourtLocationsEditor({ value, disabled, onChange }) {
  const [selState, setSelState] = useState(value[0]?.state ?? '')
  const activeState = value.find((x) => x.state === selState) ?? value[0]
  const [selDistrict, setSelDistrict] = useState(activeState?.districts[0]?.name ?? '')
  const [newState, setNewState] = useState('')
  const [newDistrict, setNewDistrict] = useState('')

  useEffect(() => {
    if (!value.some((x) => x.state === selState) && value[0]) setSelState(value[0].state)
  }, [value, selState])

  useEffect(() => {
    if (!activeState) return
    if (!activeState.districts.some((d) => d.name === selDistrict)) setSelDistrict(activeState.districts[0]?.name ?? '')
  }, [activeState, selDistrict])

  const activeDist = activeState?.districts.find((d) => d.name === selDistrict) ?? activeState?.districts[0]
  const updateState = (stateName, fn) => onChange(value.map((s) => (s.state === stateName ? fn(s) : s)))

  const addState = () => {
    const name = newState.trim()
    if (!name || value.some((s) => s.state.toLowerCase() === name.toLowerCase())) return
    onChange([...value, { state: name, highCourts: [], districts: [] }])
    setSelState(name)
    setSelDistrict('')
    setNewState('')
  }

  const addDistrict = () => {
    const name = newDistrict.trim()
    if (!activeState || !name || activeState.districts.some((d) => d.name.toLowerCase() === name.toLowerCase())) return
    updateState(activeState.state, (s) => ({ ...s, districts: [...s.districts, { name, tehsils: [] }] }))
    setSelDistrict(name)
    setNewDistrict('')
  }

  const totalTehsils = activeState?.districts.reduce((sum, d) => sum + d.tehsils.length, 0) ?? 0

  return (
    <div className="flex flex-col gap-4">
      <div className="grid sm:grid-cols-2 gap-3 items-end">
        <Select
          label="State"
          disabled={disabled || !value.length}
          value={activeState?.state ?? ''}
          onChange={(e) => setSelState(e.target.value)}
          options={value.map((s) => ({ value: s.state, label: `${s.state} (${s.districts.length} districts)` }))}
        />
        {!disabled ? (
          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <Field label="Add state" value={newState} onChange={(e) => setNewState(e.target.value)} placeholder="e.g. Bihar" />
            </div>
            <Button type="button" variant="line" size="sm" onClick={addState} disabled={!newState.trim()}>
              <Plus className="w-4 h-4" /> Add
            </Button>
          </div>
        ) : null}
      </div>

      {activeState ? (
        <>
          <p className="text-[13px] text-muted">
            {activeState.highCourts.length} High Court bench{activeState.highCourts.length === 1 ? '' : 'es'} · {activeState.districts.length} districts · {totalTehsils} tehsils
          </p>
          <div className="grid sm:grid-cols-2 gap-4 items-start">
            <Field
              label={`High Court & benches in ${activeState.state}`}
              as="textarea"
              rows={6}
              disabled={disabled}
              value={activeState.highCourts.join('\n')}
              onChange={(e) =>
                updateState(activeState.state, (s) => ({
                  ...s,
                  highCourts: e.target.value.split('\n'),
                }))
              }
              hint="One per line (e.g. MP High Court – Indore Bench)"
            />

            <div className="flex flex-col gap-3">
              <div className="flex gap-2 items-end">
                <div className="flex-1">
                  <Select
                    label="District"
                    disabled={disabled || !activeState.districts.length}
                    value={activeDist?.name ?? ''}
                    onChange={(e) => setSelDistrict(e.target.value)}
                    options={activeState.districts.length ? activeState.districts.map((d) => ({ value: d.name, label: `${d.name} (${d.tehsils.length})` })) : [{ value: '', label: 'No districts yet' }]}
                  />
                </div>
                {!disabled ? (
                  <div className="flex gap-2 items-end">
                    <div className="w-36">
                      <Field label="Add district" value={newDistrict} onChange={(e) => setNewDistrict(e.target.value)} placeholder="District name" />
                    </div>
                    <Button type="button" variant="line" size="sm" onClick={addDistrict} disabled={!newDistrict.trim()}>
                      <Plus className="w-4 h-4" />
                    </Button>
                  </div>
                ) : null}
              </div>

              <Field
                label={activeDist ? `Tehsils in ${activeDist.name}` : 'Tehsils'}
                as="textarea"
                rows={4}
                disabled={disabled || !activeDist}
                value={(activeDist?.tehsils ?? []).join('\n')}
                onChange={(e) =>
                  activeDist &&
                  updateState(activeState.state, (s) => ({
                    ...s,
                    districts: s.districts.map((d) => (d.name === activeDist.name ? { ...d, tehsils: e.target.value.split('\n') } : d)),
                  }))
                }
                hint="One tehsil per line"
              />
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}

/** Only the fields that changed, in the API's units. */
function settingsPatch(f, s) {
  const p = {}
  const num = (k, required = false) => {
    const v = numOrNull(f[k])
    if (required && v == null) return
    if (v !== s[k]) p[k] = v
  }
  num('commissionPercent', true)
  num('gstPercent', true)
  num('autoConfirmDays', true)
  num('quoteValidityDays', true)
  num('walletMaxUsePercent')
  num('minWithdrawal')
  num('challanFee')
  num('challanPlatformFee', true)
  num('challanPayHours', true)
  num('gstPlatformFee', true)
  num('itrPlatformFee', true)
  const feeRecordDiff = (curMap, origMap) => {
    const out = {}
    for (const k of Object.keys(origMap ?? {})) {
      const v = numOrNull(curMap?.[k] ?? '')
      if (v !== (origMap[k] ?? null)) out[k] = v
    }
    return out
  }
  const gstFeesPatch = feeRecordDiff(f.gstFees, s.gstFees)
  if (Object.keys(gstFeesPatch).length) p.gstFees = gstFeesPatch
  const itrFeesPatch = feeRecordDiff(f.itrFees, s.itrFees)
  if (Object.keys(itrFeesPatch).length) p.itrFees = itrFeesPatch
  for (const k of ['districts', 'states', 'declineReasons']) {
    const list = [...new Set(f[k].split('\n').map((x) => x.trim()).filter(Boolean))]
    if (list.join('\n') !== (s[k] ?? []).join('\n')) p[k] = list
  }
  const cl = normCourtLocations(f.courtLocations)
  if (JSON.stringify(cl) !== JSON.stringify(normCourtLocations(s.courtLocations))) p.courtLocations = cl
  const amounts = [...new Set(f.withdrawalAmounts.split(/[\s,]+/).filter(Boolean).map(Number))].sort((a, b) => a - b)
  if (amounts.join() !== (s.withdrawalAmounts ?? []).join()) p.withdrawalAmounts = amounts
  const inv = {}
  if (f.invLegalName.trim() !== (s.invoice?.legalName ?? '')) inv.legalName = f.invLegalName.trim()
  if (f.invGstin.trim() !== (s.invoice?.gstin ?? '')) inv.gstin = f.invGstin.trim()
  if (f.invAddress.trim() !== (s.invoice?.address ?? '')) inv.address = f.invAddress.trim()
  if (f.invEmail.trim() !== (s.invoice?.email ?? '')) inv.email = f.invEmail.trim()
  if (Object.keys(inv).length) p.invoice = inv
  if (f.supportWhatsApp.trim() !== s.supportWhatsApp) p.supportWhatsApp = f.supportWhatsApp.trim()
  const ref = {}
  if (f.refEnabled !== s.referral.enabled) ref.enabled = f.refEnabled
  if ((f.refType || null) !== s.referral.rewardType) ref.rewardType = f.refType || null
  const rv = f.refType ? numOrNull(f.refValue) : null
  if (rv !== s.referral.rewardValue || 'rewardType' in ref) ref.rewardValue = rv
  if (numOrNull(f.refCap) !== s.referral.monthlyCap) ref.monthlyCap = numOrNull(f.refCap)
  if (Object.keys(ref).length) p.referral = ref
  return p
}

export function SettingsPage() {
  const { isSuper } = useAdmin()
  const toast = useToast()
  const { data, error, loading, reload, setData } = useAdminData('/admin/settings')
  const [f, setF] = useState(null)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState('')
  useEffect(() => {
    if (data) setF(toForm(data))
  }, [data])
  const patch = useMemo(() => (f && data ? settingsPatch(f, data) : {}), [f, data])
  const dirty = Object.keys(patch).length > 0

  if (loading && !data) return <PageLoader />
  if (error) return <LoadError error={error} onRetry={reload} />
  if (!f) return null
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e })
  const ro = !isSuper

  const save = async () => {
    setBusy(true)
    setSaveError('')
    try {
      setData((await adminApi('/admin/settings', { method: 'PATCH', body: patch })).data)
      toast('Settings saved', 'green')
    } catch (e) {
      setSaveError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5 pb-24">
      <PageHead title="Commission & settings" sub={'Last changed ' + (data.updatedAt ? dateShort(new Date(data.updatedAt).getTime()) : 'never')} />
      {ro ? <Note tone="neutral">Only a super admin can change these settings.</Note> : null}

      <Section title="Commission and GST" sub="Applied to new payments. Each paid request keeps the rates that applied when it was paid.">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Platform commission (%)" type="number" min={0} max={100} step="0.01" disabled={ro} value={f.commissionPercent} onChange={set('commissionPercent')} hint="SOW: 20%. Categories can override it." />
          <Field label="GST rate (%)" type="number" min={0} max={100} step="0.01" disabled={ro} value={f.gstPercent} onChange={set('gstPercent')} hint="Default 18%. The CA must confirm the GST treatment." />
        </div>
      </Section>

      <Section title="Requests">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Auto-confirm after (days)" type="number" min={1} max={90} disabled={ro} value={f.autoConfirmDays} onChange={set('autoConfirmDays')} hint="After the advocate marks work done, if the client neither confirms nor disputes" />
          <Field label="Fee quote valid for (days)" type="number" min={1} max={90} disabled={ro} value={f.quoteValidityDays} onChange={set('quoteValidityDays')} />
        </div>
      </Section>

      <Section title="Client wallet and support">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Max wallet use per order (%)" type="number" min={0} max={100} step="0.01" disabled={ro} value={f.walletMaxUsePercent} onChange={set('walletMaxUsePercent')} hint="Leave empty for no cap" />
          <Field label="Support WhatsApp number" inputMode="numeric" disabled={ro} value={f.supportWhatsApp} onChange={(e) => setF({ ...f, supportWhatsApp: e.target.value.replace(/\D/g, '') })} placeholder="919876543210" hint="Digits with country code. Empty hides the number." />
        </div>
      </Section>

      <Section title="Advocate withdrawals">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Minimum withdrawal (₹)" type="number" min={0} step="0.01" disabled={ro} value={f.minWithdrawal} onChange={set('minWithdrawal')} hint="Leave empty for no minimum" />
          <Field label="Quick amounts (₹)" disabled={ro} value={f.withdrawalAmounts} onChange={(e) => setF({ ...f, withdrawalAmounts: e.target.value.replace(/[^\d, ]/g, '') })} placeholder="1000, 5000, 10000" hint="Up to 6, separated by commas. Shown as buttons on the withdraw screen." />
        </div>
      </Section>

      <Section title="Lists in the apps" sub="Shown on the website and in the app. One per line, in the order people see them.">
        {(() => {
          const lineList = (text) => [...new Set(String(text || '').split('\n').map((x) => x.trim()).filter(Boolean))]
          const distList = lineList(f.districts)
          const stateList = lineList(f.states)
          const missingStates = INDIA_STATES.filter((x) => !stateList.includes(x))
          const missingDist = INDIA_DISTRICTS.filter((x) => !distList.includes(x))
          return (
            <>
              <div className="grid sm:grid-cols-3 gap-4">
                <Field label="Cities / districts" as="textarea" rows={8} disabled={ro} value={f.districts} onChange={set('districts')} hint={`${distList.length} entries`} />
                <Field label="States" as="textarea" rows={8} disabled={ro} value={f.states} onChange={set('states')} hint={`${stateList.length} states / UTs`} />
                <Field label="Reasons an advocate can decline" as="textarea" rows={8} disabled={ro} value={f.declineReasons} onChange={set('declineReasons')} />
              </div>
              {!ro && (missingStates.length > 0 || missingDist.length > 0) ? (
                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-[12.5px] text-muted">
                    {missingStates.length} state(s) and {missingDist.length} city/district(s) from the all-India directory are not in the lists above.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="line"
                    onClick={() =>
                      setF({
                        ...f,
                        states: [...stateList, ...missingStates].join('\n'),
                        districts: [...distList, ...missingDist].join('\n'),
                      })
                    }>
                    Fill all India states & cities
                  </Button>
                </div>
              ) : null}
            </>
          )
        })()}
      </Section>

      <Section title="Court locations" sub="State → High Court benches → District → Tehsils shown in the advocate court picker.">
        <CourtLocationsEditor value={f.courtLocations} disabled={ro} onChange={set('courtLocations')} />
      </Section>

      <Section title="GST invoices" sub="Printed on every invoice PDF. The GST treatment must be confirmed by the CA.">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Legal name" disabled={ro} value={f.invLegalName} onChange={set('invLegalName')} />
          <Field label="GSTIN" disabled={ro} value={f.invGstin} onChange={(e) => setF({ ...f, invGstin: e.target.value.toUpperCase() })} maxLength={15} hint="Empty prints “to be added”" />
          <Field label="Registered address" disabled={ro} value={f.invAddress} onChange={set('invAddress')} />
          <Field label="Billing email" type="email" disabled={ro} value={f.invEmail} onChange={set('invEmail')} />
        </div>
      </Section>

      <Section title="e-Challan" sub="Vakeel Bhai pays the client’s challans to the department. The client pays the challan amounts plus legal charge per challan, platform charge, and GST on those charges.">
        <div className="grid sm:grid-cols-3 gap-4">
          <Field label="Legal charge per challan (₹)" type="number" min={0} step="0.01" disabled={ro} value={f.challanFee} onChange={set('challanFee')} hint="Leave empty until decided: clients cannot pay challans until set. 0 = free." />
          <Field label="Platform charge per order (₹)" type="number" min={0} step="0.01" disabled={ro} value={f.challanPlatformFee} onChange={set('challanPlatformFee')} hint="Added once per e-Challan checkout before GST. 0 = none." />
          <Field label="Pay to the department within (hours)" type="number" min={1} max={240} disabled={ro} value={f.challanPayHours} onChange={set('challanPayHours')} hint="Shown to the client after paying. Default 24." />
        </div>
      </Section>

      <Section title="GST filing pricing" sub="Set default service charges per GST type and a platform charge added before GST. Empty service charges are quoted per request.">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="GST filing platform charge (₹)" type="number" min={0} step="0.01" disabled={ro} value={f.gstPlatformFee} onChange={set('gstPlatformFee')} hint="Added on top of the GST service charge before GST. 0 = none." />
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 border-t border-line-soft">
          {Object.keys(f.gstFees ?? {}).map((k) => (
            <Field
              key={k}
              label={k + ' (₹)'}
              type="number"
              min={0}
              step="0.01"
              disabled={ro}
              value={f.gstFees[k] ?? ''}
              onChange={(e) => setF({ ...f, gstFees: { ...f.gstFees, [k]: e.target.value } })}
              placeholder="Quote per request"
            />
          ))}
        </div>
      </Section>

      <Section title="ITR filing pricing" sub="Set default service charges per ITR category and a platform charge added before GST. Empty service charges are quoted per application.">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="ITR filing platform charge (₹)" type="number" min={0} step="0.01" disabled={ro} value={f.itrPlatformFee} onChange={set('itrPlatformFee')} hint="Added on top of the ITR service charge before GST. 0 = none." />
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 border-t border-line-soft">
          {Object.keys(f.itrFees ?? {}).map((k) => (
            <Field
              key={k}
              label={k + ' (₹)'}
              type="number"
              min={0}
              step="0.01"
              disabled={ro}
              value={f.itrFees[k] ?? ''}
              onChange={(e) => setF({ ...f, itrFees: { ...f.itrFees, [k]: e.target.value } })}
              placeholder="Quote per application"
            />
          ))}
        </div>
      </Section>

      <Section title="Refer and earn (clients)" sub="The referrer is rewarded when the referred client completes their first paid service.">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[14px] font-semibold">Referral rewards on</p>
          <Toggle checked={f.refEnabled} disabled={ro} onChange={set('refEnabled')} label="Referral rewards" />
        </div>
        <div className="grid sm:grid-cols-3 gap-4">
          <Select label="Reward type" disabled={ro} value={f.refType} onChange={set('refType')} options={[{ value: '', label: 'Not set' }, { value: 'flat', label: 'Fixed amount (₹)' }, { value: 'percent', label: '% of first service fee' }]} />
          <Field label={f.refType === 'percent' ? 'Reward (%)' : 'Reward (₹)'} type="number" min={0} step="0.01" disabled={ro || !f.refType} value={f.refValue} onChange={set('refValue')} />
          <Field label="Monthly cap per user (₹)" type="number" min={0} step="0.01" disabled={ro} value={f.refCap} onChange={set('refCap')} hint="Empty = no cap" />
        </div>
      </Section>

      {saveError ? <Note tone="orange">{saveError}</Note> : null}
      {isSuper ? (
        <div className={cx('fixed bottom-0 inset-x-0 lg:left-[248px] z-20 border-t border-line bg-white px-4 sm:px-6 py-3 flex items-center justify-end gap-2 transition', dirty ? 'translate-y-0' : 'translate-y-full')}>
          <span className="mr-auto text-[13px] text-muted">Unsaved changes</span>
          <Button variant="line" onClick={() => (setF(toForm(data)), setSaveError(''))}>
            Discard
          </Button>
          <Button onClick={save} loading={busy} disabled={f.commissionPercent === '' || f.gstPercent === '' || f.autoConfirmDays === '' || f.quoteValidityDays === '' || f.challanPayHours === '' || f.challanPlatformFee === '' || f.gstPlatformFee === '' || f.itrPlatformFee === ''}>
            Save changes
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/* ---------------- team ---------------- */

export function Team() {
  const { admin: me } = useAdmin()
  const toast = useToast()
  const { data, error, loading, reload, setData } = useAdminData('/admin/users')
  const [adding, setAdding] = useState(false)
  const [resetFor, setResetFor] = useState(null)

  const update = async (a, body) => {
    try {
      const j = await adminApi('/admin/users/' + a.id, { method: 'PATCH', body })
      setData(data.map((x) => (x.id === a.id ? j.data : x)))
      toast('Saved', 'green')
    } catch (e) {
      toast(errText(e), 'red')
    }
  }

  if (loading && !data) return <PageLoader />
  if (error) return <LoadError error={error} onRetry={reload} />
  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title="Admin team"
        sub="Super admins manage settings and the team. Staff handle day-to-day work."
        right={
          <Button icon={Plus} onClick={() => setAdding(true)}>
            Add admin
          </Button>
        }
      />
      <Table
        head={['Name', 'Role', 'Status', 'Last login', '']}
        rowKey={(_r, i) => data[i].id}
        rows={data.map((a) => ({
          cells: [
            <div key="n">
              <p className="font-bold">
                {a.name}
                {a.id === me.id ? <span className="text-muted font-medium"> (you)</span> : null}
              </p>
              <p className="text-[12px] text-muted">{a.email}</p>
            </div>,
            <Dropdown
              key="r"
              disabled={a.id === me.id}
              value={a.role}
              onChange={(e) => update(a, { role: e.target.value })}
              options={[{ value: 'super_admin', label: 'Super admin' }, { value: 'staff', label: 'Staff' }]}
              aria-label={'Role of ' + a.name}
              className="h-9 w-[140px] rounded-lg border border-line-strong bg-white px-2.5 text-[13px]"
            />,
            a.status === 'active' ? <Pill tone="green">Active</Pill> : <Pill tone="red">Disabled</Pill>,
            a.lastLoginAt ? ago(new Date(a.lastLoginAt).getTime()) : 'Never',
            <div key="x" className="flex gap-2 justify-end">
              <Button size="sm" variant="line" onClick={() => setResetFor(a)}>
                Set password
              </Button>
              {a.id !== me.id ? (
                <Button size="sm" variant={a.status === 'active' ? 'danger' : 'line'} onClick={() => update(a, { status: a.status === 'active' ? 'disabled' : 'active' })}>
                  {a.status === 'active' ? 'Disable' : 'Enable'}
                </Button>
              ) : null}
            </div>,
          ],
        }))}
      />
      <AddAdmin
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(a) => {
          setData([...data, a])
          setAdding(false)
          toast('Admin added. Share the password with them privately.', 'green')
        }}
      />
      <ResetPassword admin={resetFor} onClose={() => setResetFor(null)} onDone={() => (setResetFor(null), toast('Password changed. Their sessions were ended.', 'green'))} />
    </div>
  )
}

function AddAdmin({ open, onClose, onAdded }) {
  const [f, setF] = useState({ name: '', email: '', role: 'staff', password: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) {
      setF({ name: '', email: '', role: 'staff', password: '' })
      setError('')
    }
  }, [open])
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      onAdded((await adminApi('/admin/users', { method: 'POST', body: { ...f, name: f.name.trim(), email: f.email.trim() } })).data)
      setF({ name: '', email: '', role: 'staff', password: '' })
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Drawer
      open={open}
      onClose={() => !busy && onClose()}
      title="Add admin"
      footer={
        <Button className="flex-1" onClick={save} loading={busy} disabled={f.name.trim().length < 2 || !f.email.trim() || f.password.length < 10}>
          Add admin
        </Button>
      }>
      <Field label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <Field label="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
      <Select label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} options={[{ value: 'staff', label: 'Staff' }, { value: 'super_admin', label: 'Super admin' }]} />
      <PasswordField label="Temporary password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} hint="At least 10 characters. Ask them to change it after their first login." />
      {error ? <Note tone="orange">{error}</Note> : null}
    </Drawer>
  )
}

function ResetPassword({ admin, onClose, onDone }) {
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    setPw('')
    setError('')
  }, [admin])
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      await adminApi('/admin/users/' + admin.id + '/password', { method: 'POST', body: { password: pw } })
      onDone()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={!!admin}
      onClose={() => !busy && onClose()}
      title={'Set a password for ' + (admin?.name ?? '')}
      footer={
        <Button onClick={save} loading={busy} disabled={pw.length < 10}>
          Set password
        </Button>
      }>
      <PasswordField label="New password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} hint="At least 10 characters. This logs them out everywhere." />
      {error ? <Note tone="orange">{error}</Note> : null}
    </Modal>
  )
}

/* ---------------- audit log ---------------- */

const ACTIONS = {
  'settings.updated': 'Changed settings',
  'category.created': 'Added a category',
  'category.updated': 'Edited a category',
  'category.reordered': 'Reordered categories',
  'plan.created': 'Added a plan',
  'plan.updated': 'Edited a plan',
  'admin_user.created': 'Added an admin',
  'admin_user.updated': 'Changed an admin',
  'admin_user.password_reset': "Set an admin's password",
  'admin.password_changed': 'Changed own password',
  'advocate.approved': 'Approved an advocate',
  'advocate.reupload_requested': 'Sent documents back',
  'advocate.rejected': 'Rejected an advocate',
  'advocate.blocked': 'Blocked an advocate',
  'advocate.unblocked': 'Unblocked an advocate',
  'client.blocked': 'Blocked a client',
  'client.unblocked': 'Unblocked a client',
  'membership.granted': 'Granted membership',
  'membership.revoked': 'Revoked membership',
  'request.assigned': 'Assigned a request',
  'request.reassigned': 'Reassigned a request',
  'dispute.released': 'Released payment to advocate',
  'dispute.refunded': 'Refunded dispute to client',
  'payment.refunded': 'Refunded a payment',
  'payment.refund_retried': 'Retried gateway refund',
  'withdrawal.approved': 'Approved a withdrawal',
  'withdrawal.paid': 'Marked withdrawal paid',
  'withdrawal.rejected': 'Rejected a withdrawal',
  'wallet.adjusted': 'Adjusted wallet balance',
  'offer.created': 'Created an offer',
  'offer.updated': 'Updated an offer',
  'banner.created': 'Created a banner',
  'banner.updated': 'Updated a banner',
  'banner.deleted': 'Deleted a banner',
  'content.faqs': 'Edited the FAQs',
  'content.terms': 'Edited the terms',
  'content.privacy': 'Edited the privacy policy',
  'content.refund': 'Edited the refund policy',
  'notification.broadcast': 'Sent a broadcast',
  'challan.completed': 'Completed an e-Challan order',
  'challan.refunded': 'Refunded an e-Challan order',
  'support.closed': 'Closed support ticket',
  'gst.in_review': 'Moved GST filing to review',
  'gst.documents_needed': 'Requested GST documents',
  'gst.filed': 'Marked GST filing filed',
  'gst.closed': 'Closed GST filing',
  'gst.refunded': 'Refunded GST filing fee',
}

export function AuditLogPage() {
  const [page, setPage] = useState(1)
  const [entity, setEntity] = useState('')
  const [actionInput, setActionInput] = useState('')
  const [action, setAction] = useState('')
  const [open, setOpen] = useState(null)
  useEffect(() => {
    const t = setTimeout(() => {
      if (actionInput !== action) {
        setAction(actionInput)
        setPage(1)
      }
    }, 300)
    return () => clearTimeout(t)
  }, [actionInput, action])
  const { data, meta, error, loading, reload } = useAdminData('/admin/audit-logs?limit=25&page=' + page + (entity ? '&entityType=' + entity : '') + (action.trim() ? '&action=' + encodeURIComponent(action.trim()) : ''))

  if (error) return <LoadError error={error} onRetry={reload} />
  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title="Audit log"
        sub="Every admin change, with who made it and what it was before. Entries cannot be edited."
        right={
          <div className="flex flex-wrap gap-2 items-center">
            <input
              value={actionInput}
              maxLength={60}
              onChange={(e) => setActionInput(e.target.value)}
              placeholder="Action prefix (e.g. gst.)"
              aria-label="Filter by action"
              className="h-11 px-3 rounded-xl border border-line-strong bg-white text-[14px] w-full sm:w-48"
            />
            <Select
              value={entity}
              onChange={(e) => (setEntity(e.target.value), setPage(1))}
              options={[
                { value: '', label: 'Everything' },
                { value: 'ServiceRequest', label: 'Requests' },
                { value: 'Payment', label: 'Payments' },
                { value: 'Withdrawal', label: 'Withdrawals' },
                { value: 'User', label: 'Advocates and clients' },
                { value: 'MembershipPlan', label: 'Plans' },
                { value: 'ChallanOrder', label: 'e-Challans' },
                { value: 'GstFiling', label: 'GST filings' },
                { value: 'Offer', label: 'Offers' },
                { value: 'Banner', label: 'Banners' },
                { value: 'SupportTicket', label: 'Help desk' },
                { value: 'Content', label: 'Content' },
                { value: 'Notification', label: 'Broadcasts' },
                { value: 'Settings', label: 'Settings' },
                { value: 'Category', label: 'Categories' },
                { value: 'AdminUser', label: 'Admin team' },
              ]}
            />
          </div>
        }
      />
      {loading && !data ? (
        <PageLoader />
      ) : (
        <Table
          head={['When', 'Who', 'What', 'Item']}
          empty="No changes recorded yet"
          onRow={(_r, i) => setOpen(data[i])}
          rowKey={(_r, i) => data[i].id}
          rows={data.map((a) => ({
            cells: [dateShort(new Date(a.at).getTime()) + ', ' + time(new Date(a.at).getTime()), a.actorEmail ?? '—', ACTIONS[a.action] ?? a.action, a.entityType + (a.entityId && a.entityId !== 'global' ? ' · ' + a.entityId.slice(-6) : '')],
          }))}
        />
      )}
      {meta && meta.pages > 1 ? (
        <div className="flex items-center justify-end gap-2">
          <span className="text-[13px] text-muted mr-2">
            Page {meta.page} of {meta.pages} · {meta.total} total
          </span>
          <Button size="sm" variant="line" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <Button size="sm" variant="line" disabled={page >= meta.pages} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      ) : null}
      <Drawer open={!!open} onClose={() => setOpen(null)} title={open ? ACTIONS[open.action] ?? open.action : ''}>
        {open ? (
          <>
            <p className="text-[13px] text-muted">
              {open.actorEmail} · {dateShort(new Date(open.at).getTime())}, {time(new Date(open.at).getTime())}
            </p>
            {open.before && Object.keys(open.before).length ? <JsonBlock title="Before" value={open.before} /> : null}
            {open.after && Object.keys(open.after).length ? <JsonBlock title="After" value={open.after} /> : null}
          </>
        ) : null}
      </Drawer>
    </div>
  )
}

function JsonBlock({ title, value }) {
  return (
    <div>
      <p className="text-[13px] font-bold mb-1.5">{title}</p>
      <pre className="rounded-xl bg-surface-2 p-3 text-[12px] leading-relaxed overflow-x-auto thin-scroll">{JSON.stringify(value, null, 2)}</pre>
    </div>
  )
}

/* ---------------- my account ---------------- */

export function Account() {
  const { admin } = useAdmin()
  const toast = useToast()
  const [f, setF] = useState({ currentPassword: '', newPassword: '', confirm: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mismatch = f.confirm && f.confirm !== f.newPassword
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const j = await adminApi('/admin/auth/password', { method: 'POST', body: { currentPassword: f.currentPassword, newPassword: f.newPassword } })
      adminSession.set(j.data.accessToken)
      setF({ currentPassword: '', newPassword: '', confirm: '' })
      toast('Password changed. Other devices were logged out.', 'green')
    } catch (err) {
      setError(errText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-5 max-w-3xl">
      <PageHead title="My account" sub={admin.email + ' · ' + (admin.role === 'super_admin' ? 'Super admin' : 'Staff')} />
      <Section title="Change password" sub="Changing it logs you out on every other device.">
        <form onSubmit={save} className="flex flex-col gap-4">
          <PasswordField label="Current password" autoComplete="current-password" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} />
          <PasswordField label="New password" autoComplete="new-password" value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} hint="At least 10 characters" />
          <PasswordField label="Type the new password again" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} error={mismatch ? 'The passwords do not match' : undefined} />
          {error ? <Note tone="orange">{error}</Note> : null}
          <Button type="submit" loading={busy} disabled={!f.currentPassword || f.newPassword.length < 10 || f.newPassword !== f.confirm}>
            Change password
          </Button>
        </form>
      </Section>
    </div>
  )
}
