import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Search, XCircle } from 'lucide-react'
import { Button, Card, Chip, Field, Modal, Note, PageLoader, Pill, Select, Table, cx, useToast } from '@/components/ui'
import SecureImage from '@/components/SecureImage'
import { adminApi, adminFileUrl, errText } from '@/lib/api'
import { useLive } from '@/lib/live'
import { categoryOf } from '@/lib/catalog'
import { ago, dateShort, phonePretty, time } from '@/lib/format'
import { PageHead } from '../portal/common'
import { useAdminData } from './context'
import { ReasonModal } from './money'

const TABS = [
  ['pending_review', 'Pending review'],
  ['approved', 'Approved'],
  ['rejected', 'Rejected'],
  ['cancelled', 'Cancelled'],
  ['all', 'All'],
]

const STATUS_META = {
  pending_review: ['Pending review', 'orange'],
  approved: ['Approved', 'green'],
  rejected: ['Rejected', 'red'],
  cancelled: ['Cancelled', 'neutral'],
}

const when = (d) => (d ? dateShort(new Date(d).getTime()) + ', ' + time(new Date(d).getTime()) : '—')

export function CaseTransfers() {
  const nav = useNavigate()
  const [status, setStatus] = useState('pending_review')
  const [kind, setKind] = useState('all')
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

  const { data: cats } = useAdminData('/admin/categories')
  const catName = (key) => cats?.find((c) => c.key === key)?.name || categoryOf(key).short
  const { data, meta, error, loading, reload } = useAdminData(
    '/admin/transfers?limit=25&status=' + status + '&kind=' + kind + '&page=' + page + (q.trim() ? '&q=' + encodeURIComponent(q.trim()) : ''),
  )
  useLive('admin', { 'transfer:update': reload, reconnect: reload })

  if (error) {
    return (
      <Card className="p-6 flex flex-col items-start gap-3">
        <p className="font-bold">Could not load case transfers</p>
        <p className="text-[14px] text-muted">{error}</p>
        <Button size="sm" variant="line" onClick={reload}>
          Try again
        </Button>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title="Case transfers"
        sub="Review case transfer requests submitted by advocates or clients. Approve to onboard/reassign and assign a verified advocate."
        right={
          <div className="flex flex-wrap gap-2 items-center w-full sm:w-auto">
            <Select
              value={kind}
              onChange={(e) => (setKind(e.target.value), setPage(1))}
              aria-label="Filter by transfer type"
              options={[
                { value: 'all', label: 'All types' },
                { value: 'external', label: 'External / new case' },
                { value: 'existing', label: 'Existing VB case' },
              ]}
            />
            <label className="flex items-center gap-2 h-11 px-3 rounded-xl border border-line-strong bg-white w-full sm:w-64 focus-within:border-ink">
              <Search className="size-4 text-muted" />
              <input
                value={search}
                maxLength={40}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="CT no., client, case no., court"
                className="flex-1 bg-transparent outline-none text-[14px]"
                aria-label="Search case transfers"
              />
            </label>
          </div>
        }
      />

      <div className="flex flex-wrap gap-2">
        {TABS.map(([k, l]) => (
          <Chip key={k} active={status === k} onClick={() => (setStatus(k), setPage(1))}>
            {l}
          </Chip>
        ))}
      </div>

      {loading && !data ? (
        <PageLoader />
      ) : (
        <Table
          head={['Transfer', 'Type & Initiator', 'Client', 'Category & Court', 'Reason', 'Status', 'When']}
          empty="No case transfer requests here"
          onRow={(_r, i) => nav('/admin/transfers/' + data[i].id)}
          rowKey={(_r, i) => data[i].id}
          rows={data.map((t) => {
            const st = STATUS_META[t.status] ?? [t.status, 'neutral']
            return {
              cells: [
                <div key="n">
                  <p className="font-bold">{t.id}</p>
                  {t.convertedRequestNumber || t.sourceRequestNumber ? (
                    <p className="text-[12px] text-gold-text font-semibold">{t.convertedRequestNumber || t.sourceRequestNumber}</p>
                  ) : null}
                </div>,
                <div key="k">
                  <p className="font-semibold text-[13px]">{t.kind === 'external' ? 'External case' : 'Existing VB case'}</p>
                  <p className="text-[12px] text-muted">
                    By {t.initiatedByRole === 'advocate' ? 'Adv. ' + t.initiatedByName : t.initiatedByName} ({t.initiatedByRole})
                  </p>
                </div>,
                <div key="c">
                  <p className="font-semibold">{t.clientName}</p>
                  <p className="text-[12px] text-muted">+91 {phonePretty(t.clientPhone)}</p>
                </div>,
                <div key="cat">
                  <p className="font-semibold">{catName(t.category)}</p>
                  <p className="text-[12px] text-muted truncate max-w-[180px]">{[t.caseNumber, t.courtName || t.district].filter(Boolean).join(' · ')}</p>
                </div>,
                <p key="r" className="text-[12.5px] text-text-2 max-w-[200px] truncate">
                  {t.transferReason}
                </p>,
                <Pill key="s" tone={st[1]}>
                  {st[0]}
                </Pill>,
                ago(new Date(t.createdAt).getTime()),
              ],
            }
          })}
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
    </div>
  )
}

export function CaseTransferDetail() {
  const { id } = useParams()
  const toast = useToast()
  const { data: t, error, loading, reload } = useAdminData('/admin/transfers/' + id)
  const { data: cats } = useAdminData('/admin/categories')
  const [selectedAdv, setSelectedAdv] = useState('')
  const [adminNote, setAdminNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [previewPath, setPreviewPath] = useState(null)

  useLive('admin', { 'transfer:update': (p) => p.number === id && reload(), reconnect: reload })

  if (loading && !t) return <PageLoader />
  if (error) {
    return (
      <Card className="p-6 flex flex-col items-start gap-3">
        <p className="font-bold">Could not load this case transfer</p>
        <p className="text-[14px] text-muted">{error}</p>
        <Button size="sm" variant="line" onClick={reload}>
          Try again
        </Button>
      </Card>
    )
  }

  const st = STATUS_META[t.status] ?? [t.status, 'neutral']
  const catLabel = cats?.find((c) => c.key === t.category)?.name || categoryOf(t.category).name

  const approve = async () => {
    if (busy) return
    setBusy(true)
    try {
      await adminApi('/admin/transfers/' + t.id + '/approve', {
        method: 'POST',
        body: {
          ...(selectedAdv ? { advocateId: selectedAdv } : {}),
          ...(adminNote.trim() ? { adminNote: adminNote.trim() } : {}),
        },
      })
      toast('Case transfer approved', 'green')
      reload()
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Link to="/admin/transfers" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-text self-start">
        <ArrowLeft className="size-4" /> Case transfers
      </Link>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-[22px] font-bold">
            {t.id} · {t.kind === 'external' ? 'External case transfer' : 'Existing case transfer (' + t.sourceRequestNumber + ')'}
          </h1>
          <p className="text-[13.5px] text-muted">
            Submitted {when(t.createdAt)} by {t.initiatedByRole === 'advocate' ? 'Adv. ' : ''}
            {t.initiatedByName} (+91 {phonePretty(t.initiatorPhone)})
          </p>
        </div>
        <Pill tone={st[1]}>{st[0]}</Pill>
        {t.convertedRequestNumber ? (
          <Link to={'/admin/case-files/' + t.convertedRequestNumber}>
            <Button variant="line">Open case {t.convertedRequestNumber}</Button>
          </Link>
        ) : null}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_380px] items-start">
        <div className="flex flex-col gap-4">
          <Card className="p-5 flex flex-col gap-3">
            <p className="font-bold text-[15px]">Case & transfer details</p>
            <div className="grid sm:grid-cols-2 gap-2 text-[14px]">
              <p><span className="text-muted">Category: </span><span className="font-semibold">{catLabel}</span></p>
              <p><span className="text-muted">District / Language: </span><span className="font-semibold">{t.district} · {t.language}</span></p>
              <p><span className="text-muted">Court / forum: </span><span className="font-semibold">{t.courtName || '—'}</span></p>
              <p><span className="text-muted">Case / CNR no.: </span><span className="font-mono font-semibold">{t.caseNumber || '—'}</span></p>
              {t.currentStage ? <p><span className="text-muted">Current stage: </span><span className="font-semibold">{t.currentStage}</span></p> : null}
              {t.fromAdvocateName ? <p><span className="text-muted">Current advocate: </span><span className="font-semibold">{t.fromAdvocateName}</span></p> : null}
            </div>
            <div className="pt-2 border-t border-line-soft">
              <p className="text-[12px] font-semibold text-muted mb-1">Reason for transfer</p>
              <p className="text-[14px] text-text-2 whitespace-pre-wrap">{t.transferReason}</p>
            </div>
            <div className="pt-2 border-t border-line-soft">
              <p className="text-[12px] font-semibold text-muted mb-1">Case summary</p>
              <p className="text-[14px] text-text-2 whitespace-pre-wrap leading-relaxed">{t.summary}</p>
            </div>
            {t.docs?.length ? (
              <div className="pt-2 border-t border-line-soft">
                <p className="text-[12px] font-semibold text-muted mb-2">Attached documents ({t.docs.length})</p>
                <div className="flex flex-wrap gap-2">
                  {t.docs.map((d) => {
                    const p = '/admin/transfers/' + t.id + '/attachments/' + d.id
                    return (
                      <button key={d.id} type="button" onClick={() => setPreviewPath(p)} className="rounded-lg overflow-hidden border border-line hover:border-ink">
                        <SecureImage load={adminFileUrl} path={p} alt="Transfer attachment" className="size-20 object-cover" />
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}
          </Card>

          <Card className="p-5 flex flex-col gap-2">
            <p className="font-bold text-[15px]">Client details</p>
            <p className="text-[14px]">
              <span className="text-muted">Name: </span>
              <span className="font-semibold">{t.clientName}</span>
            </p>
            <p className="text-[14px]">
              <span className="text-muted">Mobile: </span>
              <span className="font-semibold">+91 {phonePretty(t.clientPhone)}</span>
            </p>
            {t.clientEmail ? (
              <p className="text-[14px]">
                <span className="text-muted">Email: </span>
                <span className="font-semibold">{t.clientEmail}</span>
              </p>
            ) : null}
            {t.status === 'pending_review' && t.initiatedByRole === 'advocate' && t.kind === 'external' ? (
              <Note tone="neutral">The client does not see this external case until you approve it.</Note>
            ) : null}
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          {t.status === 'pending_review' ? (
            <Card className="p-5 flex flex-col gap-4">
              <p className="font-bold text-[15px]">Review & assign</p>
              <div className="flex flex-col gap-2">
                <p className="text-[12.5px] font-semibold text-text-2">Assign to a verified advocate (optional)</p>
                <button
                  type="button"
                  onClick={() => setSelectedAdv('')}
                  className={cx('rounded-xl border p-3 text-left text-[13px]', !selectedAdv ? 'border-ink bg-surface font-semibold' : 'border-line')}
                >
                  Approve into Request queue (assign later)
                </button>
                {(t.eligible ?? []).length === 0 ? (
                  <p className="text-[12px] text-muted">No eligible advocate online in this category yet — you can approve to the Request queue first.</p>
                ) : (
                  <div className="flex flex-col gap-2 max-h-72 overflow-y-auto thin-scroll">
                    {t.eligible.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setSelectedAdv(a.id)}
                        className={cx('rounded-xl border p-3 text-left flex flex-col gap-0.5', selectedAdv === a.id ? 'border-ink bg-gold-wash' : 'border-line hover:border-line-strong')}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[13.5px]">Adv. {a.name}</span>
                          {a.sameDistrict ? <Pill tone="green" dot={false}>Same district</Pill> : null}
                        </div>
                        <span className="text-[12px] text-muted">
                          {a.district} · {a.years} yrs · {a.activeCases} active
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <Field label="Admin note (optional)" as="textarea" value={adminNote} onChange={(e) => setAdminNote(e.target.value)} maxLength={500} />

              <Button icon={CheckCircle2} loading={busy} onClick={approve}>
                {selectedAdv ? 'Approve & assign advocate' : 'Approve transfer'}
              </Button>
              <Button variant="danger" icon={XCircle} disabled={busy} onClick={() => setRejecting(true)}>
                Reject transfer
              </Button>
            </Card>
          ) : (
            <Card className="p-5 flex flex-col gap-2">
              <p className="font-bold text-[15px]">Decision</p>
              <Pill tone={st[1]}>{st[0]}</Pill>
              {t.reviewedAt ? <p className="text-[12.5px] text-muted">Reviewed {when(t.reviewedAt)}</p> : null}
              {t.assignedAdvocateName ? <p className="text-[13.5px]"><span className="text-muted">Assigned to: </span><span className="font-semibold">{t.assignedAdvocateName}</span></p> : null}
              {t.adminNote ? <p className="text-[13.5px] text-text-2">Note: {t.adminNote}</p> : null}
              {t.rejectionReason ? <Note tone="orange">Rejected: {t.rejectionReason}</Note> : null}
            </Card>
          )}
        </div>
      </div>

      <ReasonModal
        open={rejecting}
        title={'Reject ' + t.id}
        intro="The sender will be notified with your reason."
        action="Reject transfer"
        danger
        onClose={() => setRejecting(false)}
        onSubmit={async (reason) => {
          await adminApi('/admin/transfers/' + t.id + '/reject', { method: 'POST', body: { reason } })
          setRejecting(false)
          toast('Transfer rejected', 'green')
          reload()
        }}
      />

      <Modal open={!!previewPath} wide onClose={() => setPreviewPath(null)} title="Transfer attachment">
        {previewPath ? <SecureImage load={adminFileUrl} path={previewPath} alt="Attachment" className="max-h-[75vh] w-auto mx-auto rounded-lg object-contain" /> : null}
      </Modal>
    </div>
  )
}
