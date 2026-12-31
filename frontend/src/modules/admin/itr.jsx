import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import { BillRow, Button, Card, Chip, Field, Modal, Note, PageLoader, Pill, Select, Table, useToast } from '@/components/ui'
import SecureImage from '@/components/SecureImage'
import { CAPITAL_GAINS_LABEL } from '@/lib/itrEligibility'
import { adminApi, adminFileUrl, errText } from '@/lib/api'
import { useLive } from '@/lib/live'
import { inr } from '@/lib/money'
import { dateShort, time } from '@/lib/format'
import { PageHead } from '../portal/common'
import { useAdmin, useAdminData } from './context'
import { ReasonModal } from './money'

const when = (d) => (d ? dateShort(new Date(d).getTime()) + ', ' + time(new Date(d).getTime()) : '—')

const ITR_STATUS = {
  draft: ['Draft', 'neutral'],
  requested: ['Requested', 'orange'],
  in_review: ['In review', 'blue'],
  documents_needed: ['Documents needed', 'orange'],
  fee_pending: ['Fee pending', 'gold'],
  paid: ['Paid', 'green'],
  processing: ['Processing', 'blue'],
  filed: ['Filed', 'green'],
  closed: ['Closed', 'neutral'],
  doc_replaced: ['Document replaced', 'blue'],
  doc_removed: ['Document removed', 'orange'],
  override: ['Admin override', 'orange'],
}

const ITR_EDIT_STATUS = ['requested', 'in_review', 'documents_needed', 'fee_pending', 'paid', 'processing', 'filed', 'closed']

const REGIME_LABEL = { new: 'New tax regime', old: 'Old tax regime', unsure: 'Let CA suggest' }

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

export function ItrFilings() {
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
  const { data, meta, error, loading, reload } = useAdminData('/admin/itr-filings?status=' + status + '&page=' + page + (q.trim() ? '&q=' + encodeURIComponent(q.trim()) : ''))
  useLive('admin', { 'itr:update': reload, reconnect: reload })
  if (error) return <LoadError error={error} onRetry={reload} />
  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title="ITR filing"
        sub="Client ITR applications. Review details and uploaded documents, set the fee, track payment, file and record the acknowledgement number."
        right={
          <label className="flex items-center gap-2 h-11 px-3 rounded-xl border border-line-strong bg-white w-full sm:w-72 focus-within:border-ink">
            <Search className="size-4 text-muted" />
            <input value={search} maxLength={40} onChange={(e) => setSearch(e.target.value)} placeholder="ITR no., client, PAN or AY 2026-27" className="flex-1 bg-transparent outline-none text-[14px]" aria-label="Search ITR filings" />
          </label>
        }
      />
      <div className="flex flex-wrap gap-2">
        {[
          ['open', 'Open'],
          ['requested', 'New'],
          ['in_review', 'In review'],
          ['documents_needed', 'Documents needed'],
          ['fee_pending', 'Fee pending'],
          ['paid', 'Paid'],
          ['processing', 'Processing'],
          ['filed', 'Filed'],
          ['closed', 'Closed'],
          ['draft', 'Drafts'],
          ['all', 'All'],
        ].map(([k, l]) => (
          <Chip key={k} active={status === k} onClick={() => (setStatus(k), setPage(1))}>
            {l}
          </Chip>
        ))}
      </div>
      {loading && !data ? (
        <PageLoader />
      ) : (
        <Table
          head={['Application', 'Client', 'AY & Form', 'PAN', 'Fee', 'Status']}
          empty="No ITR applications here"
          rowKey={(_r, i) => data[i].id}
          onRow={(_r, i) => nav('/admin/itr-filings/' + data[i].id)}
          rows={data.map((g) => ({
            cells: [
              <div key="n">
                <p className="font-bold">{g.id}</p>
                <p className="text-[12px] text-muted">{when(g.createdAt)}</p>
              </div>,
              <div key="c">
                <p className="font-semibold">{g.client}</p>
                <p className="text-[12px] text-muted">{g.applicantName}</p>
              </div>,
              <div key="f">
                <p className="font-semibold">AY {g.assessmentYear}</p>
                <p className="text-[12px] text-muted">{g.filingType}</p>
                {(g.incomeSources ?? []).length ? <p className="text-[11.5px] text-muted truncate max-w-[230px]">{g.incomeSources.join(', ')}</p> : null}
              </div>,
              <span key="p" className="font-mono text-[13px]">{g.pan}</span>,
              g.feeWaived ? 'Waived (₹0)' : g.fee ? inr(g.fee.total) + (g.paid ? ' · paid' : g.refunded ? ' · refunded' : ' · unpaid') : 'Not set',
              <Pill key="s" tone={ITR_STATUS[g.status]?.[1] ?? 'neutral'}>{ITR_STATUS[g.status]?.[0] ?? g.status}</Pill>,
            ],
          }))}
        />
      )}
      {meta && meta.pages > 1 ? (
        <div className="flex items-center gap-2 justify-end">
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
    </div>
  )
}

export function ItrFilingDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const toast = useToast()
  const { isSuper } = useAdmin()
  const { data: g, error, loading, reload } = useAdminData('/admin/itr-filings/' + id)
  const [f, setF] = useState({ status: 'in_review', fee: '', platformFee: '', filedRef: '', note: '', overrideMissingDocs: false, overrideReason: '' })
  const [busy, setBusy] = useState(false)
  const [refunding, setRefunding] = useState(false)
  const [previewDoc, setPreviewDoc] = useState(null)
  const syncedId = useRef('')
  useLive('admin', { 'itr:update': (p) => p.number === id && reload(), reconnect: reload })
  useEffect(() => {
    const syncKey = g ? `${g.id}:${g.status}:${g.fee?.fee ?? ''}:${g.fee?.platformFee ?? ''}` : ''
    if (g && syncedId.current !== syncKey) {
      syncedId.current = syncKey
      setF({
        status: g.status === 'requested' ? 'in_review' : g.status === 'draft' ? 'closed' : g.status,
        fee: g.fee ? String(g.fee.fee) : '',
        platformFee: g.fee ? String(g.fee.platformFee ?? 0) : '',
        filedRef: g.filedRef ?? '',
        note: '',
        overrideMissingDocs: false,
        overrideReason: '',
      })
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
      await adminApi('/admin/itr-filings/' + id + '/update', { method: 'POST', body })
      syncedId.current = ''
      toast('Updated. The client is notified.', 'green')
      reload()
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setBusy(false)
    }
  }

  const checklist = g.docChecklist ?? []
  const byKey = new Map()
  const extraDocs = []
  for (const d of g.docs ?? []) {
    if (d.requirementKey && checklist.some((c) => c.key === d.requirementKey)) {
      byKey.set(d.requirementKey, [...(byKey.get(d.requirementKey) ?? []), d])
    } else {
      extraDocs.push(d)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHead
        back="/admin/itr-filings"
        title={g.id + ' · AY ' + g.assessmentYear}
        sub={g.client.name + ' · +91 ' + g.client.phone}
        right={g.ticket ? <Button variant="line" onClick={() => nav('/admin/support/' + g.ticket)}>Open chat ({g.ticket})</Button> : null}
      />
      <div className="grid lg:grid-cols-[1fr_340px] gap-5 items-start">
        <div className="flex flex-col gap-4">
          <Card className="p-5 flex flex-col gap-2">
            <BillRow label="Applicant name" value={g.applicantName} />
            <BillRow label="PAN" value={g.pan} />
            <BillRow label="Assessment year" value={'AY ' + g.assessmentYear} />
            <BillRow label="Filing category" value={g.filingType} />
            <BillRow label="Income sources" value={(g.incomeSources ?? []).join(', ') || '—'} />
            {(g.incomeSources ?? []).includes('Capital Gains') && g.capitalGainsType ? (
              <BillRow label="Capital gains type" value={CAPITAL_GAINS_LABEL[g.capitalGainsType] ?? g.capitalGainsType} />
            ) : null}
            <BillRow label="Annual income range" value={g.annualIncomeRange} />
            <BillRow label="Preferred tax regime" value={REGIME_LABEL[g.taxRegime] ?? g.taxRegime} />
            <BillRow label="Contact mobile" value={'+91 ' + g.contactPhone} />
            <BillRow label="Contact email" value={g.contactEmail} />
            {g.eligibility?.additionalChecks?.length ? (
              <Note tone="gold" className="mt-2">
                <p className="font-semibold mb-1">Eligibility / CA verification notes</p>
                <ul className="list-disc pl-4 flex flex-col gap-0.5 text-[12.5px]">
                  {g.eligibility.additionalChecks.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </Note>
            ) : null}
            {g.note ? <p className="text-[14px] text-text-2 whitespace-pre-wrap mt-2 pt-2 border-t border-line-soft">{g.note}</p> : null}
          </Card>

          <Card className="p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <p className="font-bold">Documents ({g.docs.length})</p>
            </div>
            {checklist.length ? (
              <div className="flex flex-col gap-3">
                {checklist.map((c) => {
                  const files = byKey.get(c.key) ?? []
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
                              <SecureImage load={adminFileUrl} path={'/admin/itr-filings/' + g.id + '/documents/' + d.id} alt={d.name || c.name} className="size-24 object-cover" />
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            ) : null}
            {extraDocs.length ? (
              <div>
                <p className="text-[13px] font-semibold text-muted mb-2">{checklist.length ? 'Additional supporting documents' : 'Uploaded documents'}</p>
                <div className="flex flex-wrap gap-3">
                  {extraDocs.map((d) => (
                    <button key={d.id} type="button" onClick={() => setPreviewDoc(d)} className="rounded-lg overflow-hidden border border-line hover:border-ink focus:outline-none">
                      <SecureImage load={adminFileUrl} path={'/admin/itr-filings/' + g.id + '/documents/' + d.id} alt={d.name || 'Document'} className="size-24 object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            ) : !checklist.length ? (
              <p className="text-[13px] text-muted">No documents yet. Ask for them by setting "Documents needed".</p>
            ) : null}
            <Modal open={!!previewDoc} wide onClose={() => setPreviewDoc(null)} title={previewDoc?.name || 'ITR document'}>
              {previewDoc ? <SecureImage load={adminFileUrl} path={'/admin/itr-filings/' + g.id + '/documents/' + previewDoc.id} alt={previewDoc.name || 'Document'} className="max-h-[75vh] w-auto mx-auto rounded-lg object-contain" /> : null}
            </Modal>
          </Card>

          <Card className="p-5">
            <p className="font-bold mb-3">History</p>
            {g.events.map((e, i) => (
              <p key={i} className="text-[13px] py-1.5 border-t border-line-soft first:border-0">
                <span className="font-semibold">{ITR_STATUS[e.status]?.[0] ?? (e.status === 'paid' ? 'Paid' : e.status)}</span> · {when(e.at)} {e.note ? <span className="text-muted">· {e.note}</span> : null}
              </p>
            ))}
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          <Card className="p-4 flex flex-col gap-3">
            <p className="text-[12px] font-semibold text-muted">Status</p>
            <Pill tone={ITR_STATUS[g.status]?.[1] ?? 'neutral'}>{ITR_STATUS[g.status]?.[0] ?? g.status}</Pill>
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
            {g.payment ? (
              <>
                <BillRow label="Payment ref" value={g.payment.id} />
                {g.payment.invoiceNo ? <BillRow label="Invoice" value={g.payment.invoiceNo} /> : null}
              </>
            ) : null}
            {g.filedRef ? <BillRow label="Acknowledgement" value={g.filedRef} /> : null}
          </Card>
          {g.status !== 'closed' ? (
            <Card className="p-4 flex flex-col gap-3">
              <p className="font-bold">Update</p>
              {(g.status === 'draft' || (g.missingRequiredDocs?.length ?? 0) > 0) ? (
                <Note tone={g.docOverride ? 'neutral' : 'orange'}>
                  {g.docOverride
                    ? 'Document override active (' + g.docOverride.reason + '). Missing: ' + (g.missingRequiredDocs?.map((d) => d.name).join(', ') || 'draft')
                    : g.status === 'draft'
                      ? 'Draft application — waiting for client submission. Close abandoned drafts or use super-admin override.'
                      : 'Missing required documents: ' + g.missingRequiredDocs.map((d) => d.name).join(', ')}
                </Note>
              ) : null}
              <Select
                label="Status"
                value={f.status}
                onChange={(e) => setF({ ...f, status: e.target.value })}
                options={ITR_EDIT_STATUS.map((k) => ({ value: k, label: ITR_STATUS[k][0] }))}
              />
              {!g.paid ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <Field label="Service charge (₹)" type="number" min={0} step="0.01" value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} hint="0 = waive" />
                  <Field label="Platform charge (₹)" type="number" min={0} step="0.01" value={f.platformFee} onChange={(e) => setF({ ...f, platformFee: e.target.value })} hint="Before GST" />
                </div>
              ) : null}
              {f.status === 'filed' ? (
                <Field label="Acknowledgement number" value={f.filedRef} onChange={(e) => setF({ ...f, filedRef: e.target.value.toUpperCase() })} />
              ) : null}
              {isSuper &&
              !g.docOverride &&
              ((g.status === 'draft' && f.status !== 'closed') || ((g.missingRequiredDocs?.length ?? 0) > 0 && ['fee_pending', 'paid', 'processing', 'filed'].includes(f.status))) ? (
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
              <Button loading={busy} onClick={save}>
                Save and notify the client
              </Button>
              {g.paid && isSuper ? (
                <Button variant="danger" onClick={() => setRefunding(true)}>
                  Refund the fee and close
                </Button>
              ) : null}
            </Card>
          ) : null}
        </div>
      </div>

      <ReasonModal
        open={refunding}
        title={'Refund ' + g.id}
        intro={g.fee ? inr(g.fee.total) + ' goes back to the client and the application closes.' : ''}
        action="Refund"
        danger
        onClose={() => setRefunding(false)}
        onSubmit={async (reason) => {
          await adminApi('/admin/itr-filings/' + id + '/refund', { method: 'POST', body: { reason } })
          setRefunding(false)
          reload()
        }}
      />
    </div>
  )
}
