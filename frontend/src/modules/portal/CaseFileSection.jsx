import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Calendar, Eye, EyeOff, FileText, Pencil, Plus, Scale, Upload } from 'lucide-react'
import { Button, Card, Chip, Drawer, Field, Modal, Note, PageLoader, Pill, cx, useToast } from '@/components/ui'
import SecureImage from '@/components/SecureImage'
import { errText, uploadForm, userApi } from '@/lib/api'
import { useLive } from '@/lib/live'
import { dateShort, time } from '@/lib/format'
import { PageHead } from './common'

/** Shared live-reloading hook for client/advocate case-file endpoints. */
export function useCaseFileData(path, requestNumber) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const reload = useCallback(async () => {
    if (!path) return
    setLoading(true)
    try {
      setData((await userApi(path)).data)
      setError('')
    } catch (e) {
      setError(errText(e))
    } finally {
      setLoading(false)
    }
  }, [path])
  useEffect(() => {
    reload()
  }, [reload])
  useLive('user', { 'request:update': (p) => (!requestNumber || p.number === requestNumber) && reload(), reconnect: reload })
  return { data, loading, error, reload }
}

const MAX_MB = 5
const VALID_IMG = /^image\/(jpeg|png|webp)$/

export const CASE_STAGES = [
  'Hearing attended',
  'Filing / Drafting',
  'Arguments',
  'Evidence / Documents',
  'Order / Judgment',
  'Admin note',
  'Other update',
]

export const CASE_DIARY_STATUSES = [
  'Notice',
  'Appearance',
  'Filing / Drafting',
  'Evidence',
  'Arguments',
  'Order / Judgment',
  'Disposed',
]

const todayYmd = () => {
  const d = new Date(Date.now() + 19800000)
  return d.toISOString().slice(0, 10)
}

const toYmd = (iso) => {
  if (!iso) return ''
  const d = new Date(new Date(iso).getTime() + 19800000)
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10)
}

const fmtDate = (iso) => (iso ? dateShort(new Date(iso).getTime()) : '—')
const fmtDateTime = (iso) => (iso ? dateShort(new Date(iso).getTime()) + ', ' + time(new Date(iso).getTime()) : '—')

const CLOSED_CASE_STATUSES = ['completed', 'refunded', 'cancelled']

const STAGE_TONE = {
  'Hearing attended': 'blue',
  'Filing / Drafting': 'gold',
  Arguments: 'blue',
  'Evidence / Documents': 'neutral',
  'Order / Judgment': 'green',
  'Admin note': 'orange',
  'Other update': 'neutral',
}

/**
 * Shared Case File viewer & updater used by Admin, Advocate Web, and Client Web.
 * Shows case header (court, case number, next hearing date), hearing/progress log,
 * and merged full case timeline (milestones + hearing entries).
 */
export function CaseFileSection({
  caseFile,
  caseId,
  loading,
  error,
  onRetry,
  fileUrlLoader,
  fileBasePath,
  fullHistoryTo,
  canAdd = false,
  isAdmin = false,
  stageOptions,
  addLabel = 'Add hearing update',
  onAddEntry,
  onUpdateMeta,
  onToggleVisibility,
}) {
  const nav = useNavigate()
  const toast = useToast()
  const [view, setView] = useState('updates') // 'updates' | 'full'
  const [adding, setAdding] = useState(false)
  const [editingMeta, setEditingMeta] = useState(false)
  const [hideTarget, setHideTarget] = useState(null)
  const [previewPath, setPreviewPath] = useState(null)

  const stages = stageOptions ?? (isAdmin ? CASE_STAGES : CASE_STAGES.filter((s) => s !== 'Admin note'))

  if (loading && !caseFile) {
    return (
      <Card className="p-5">
        <p className="font-bold text-[15px]">Case file & hearing history</p>
        <p className="text-[13px] text-muted mt-1">Loading case history…</p>
      </Card>
    )
  }

  if (error && !caseFile) {
    return (
      <Card className="p-5 flex flex-col items-start gap-2.5">
        <p className="font-bold text-[15px]">Could not load case file</p>
        <p className="text-[13px] text-muted">{error}</p>
        {onRetry ? (
          <Button size="sm" variant="line" onClick={onRetry}>
            Try again
          </Button>
        ) : null}
      </Card>
    )
  }

  const meta = caseFile?.caseMeta ?? {}
  const entries = caseFile?.entries ?? []
  const milestones = caseFile?.milestones ?? []
  const isClosed = CLOSED_CASE_STATUSES.includes(caseFile?.status)
  const allowAdd = !isClosed && canAdd && !!onAddEntry
  const allowEditMeta = !isClosed && !!onUpdateMeta

  // Merge lifecycle milestones + visible hearing updates into one chronological Full History
  const merged = [
    ...milestones.map((m, idx) => ({
      id: 'm-' + idx + '-' + m.key,
      kind: 'milestone',
      sortAt: new Date(m.at).getTime(),
      title: m.title,
      at: m.at,
      note: m.note,
    })),
    ...entries
      .filter((e) => isAdmin || !e.hidden)
      .map((e) => ({
        id: 'e-' + e.id,
        kind: 'entry',
        sortAt: new Date(e.eventDate || e.createdAt).getTime(),
        entry: e,
      })),
  ].sort((a, b) => b.sortAt - a.sortAt)

  return (
    <Card className="p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Scale className="size-4 text-gold-text" />
          <p className="font-bold text-[15px]">Case file & hearing history</p>
          <Pill tone="neutral" dot={false}>
            {entries.filter((e) => !e.hidden).length} update{entries.filter((e) => !e.hidden).length === 1 ? '' : 's'}
          </Pill>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {allowEditMeta ? (
            <Button size="sm" variant="line" icon={Pencil} onClick={() => setEditingMeta(true)}>
              Edit case details
            </Button>
          ) : null}
          {allowAdd ? (
            <Button size="sm" icon={Plus} onClick={() => setAdding(true)}>
              {addLabel}
            </Button>
          ) : null}
        </div>
      </div>

      <CaseMetaGrid meta={meta} />

      <div className="flex flex-wrap gap-2">
        <Chip active={view === 'updates'} onClick={() => setView('updates')}>
          Hearing & progress updates ({entries.filter((e) => isAdmin || !e.hidden).length})
        </Chip>
        <Chip active={!fullHistoryTo && view === 'full'} onClick={() => (fullHistoryTo ? nav(fullHistoryTo) : setView('full'))}>
          Full case history ({merged.length})
        </Chip>
      </div>

      {view === 'updates' ? (
        entries.length === 0 ? (
          <p className="text-[13px] text-muted">
            {allowAdd
              ? 'No hearing or progress updates yet. Log an update after every hearing or court filing.'
              : isClosed
                ? 'This case is closed. No hearing or progress updates were logged.'
                : 'No hearing or progress updates posted yet. Updates added by your advocate appear here automatically.'}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {entries.map((e) => (
              <EntryRow
                key={e.id}
                e={e}
                isAdmin={isAdmin}
                fileUrlLoader={fileUrlLoader}
                fileBasePath={fileBasePath}
                onPreview={setPreviewPath}
                onToggleHide={onToggleVisibility ? () => setHideTarget(e) : null}
              />
            ))}
          </div>
        )
      ) : (
        <div className="flex flex-col gap-2.5">
          {merged.map((item) =>
            item.kind === 'milestone' ? (
              <div key={item.id} className="rounded-xl border border-line-soft bg-page px-3.5 py-2.5 flex flex-col gap-0.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold">{item.title}</span>
                  <span className="text-[11.5px] text-muted">{fmtDateTime(item.at)}</span>
                </div>
                {item.note ? <p className="text-[12.5px] text-text-2">{item.note}</p> : null}
              </div>
            ) : (
              <EntryRow
                key={item.id}
                e={item.entry}
                isAdmin={isAdmin}
                fileUrlLoader={fileUrlLoader}
                fileBasePath={fileBasePath}
                onPreview={setPreviewPath}
                onToggleHide={onToggleVisibility ? () => setHideTarget(item.entry) : null}
              />
            ),
          )}
        </div>
      )}

      {adding ? (
        <AddCaseEntryDrawer
          stages={stages}
          initialMeta={meta}
          defaultStage={isAdmin ? 'Admin note' : stages[0]}
          onClose={() => setAdding(false)}
          onSubmit={async (formDataOrJson) => {
            await onAddEntry(formDataOrJson)
            setAdding(false)
            toast('Case file updated', 'green')
          }}
        />
      ) : null}

      {editingMeta ? (
        <EditMetaDrawer
          caseId={caseId || caseFile?.id}
          meta={meta}
          onClose={() => setEditingMeta(false)}
          onSave={async (payload) => {
            await onUpdateMeta(payload)
            setEditingMeta(false)
            toast('Case details saved', 'green')
          }}
        />
      ) : null}

      {hideTarget ? (
        <VisibilityModal
          entry={hideTarget}
          onClose={() => setHideTarget(null)}
          onConfirm={async (reason) => {
            await onToggleVisibility(hideTarget.id, !hideTarget.hidden, reason)
            setHideTarget(null)
            toast(hideTarget.hidden ? 'Entry restored' : 'Entry hidden', 'green')
          }}
        />
      ) : null}

      <Modal open={!!previewPath} wide onClose={() => setPreviewPath(null)} title="Case file attachment">
        {previewPath ? <SecureImage load={fileUrlLoader} path={previewPath} alt="Case attachment" className="max-h-[75vh] w-auto mx-auto rounded-lg object-contain" /> : null}
      </Modal>
    </Card>
  )
}

/** Dedicated full case history page (milestones + hearing/progress updates) for Client, Advocate, and Admin. */
export function CaseHistoryPage({
  apiBase,
  backTo,
  apiCall = userApi,
  fileUrlLoader,
  isAdmin = false,
  liveScope = 'user',
  liveEvent = 'request:update',
}) {
  const { id } = useParams()
  const [caseFile, setCaseFile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [previewPath, setPreviewPath] = useState(null)

  const reload = useCallback(async () => {
    if (!id) return
    setLoading(true)
    try {
      setCaseFile((await apiCall(apiBase + '/' + id + '/case-file')).data)
      setError('')
    } catch (e) {
      setError(errText(e))
    } finally {
      setLoading(false)
    }
  }, [apiBase, apiCall, id])

  useEffect(() => {
    reload()
  }, [reload])

  useLive(liveScope, { [liveEvent]: (p) => (!p?.number || p.number === id) && reload(), reconnect: reload })

  const back = backTo ? backTo + '/' + id : true
  if (loading && !caseFile) return <PageLoader />
  if (error && !caseFile) {
    return (
      <div className="flex flex-col gap-4 max-w-3xl">
        <PageHead title="Full case history" sub={id} back={back} />
        <Card className="p-5 flex flex-col items-start gap-2.5">
          <p className="font-bold text-[15px]">Could not load case history</p>
          <p className="text-[13px] text-muted">{error}</p>
          <Button size="sm" variant="line" onClick={reload}>
            Try again
          </Button>
        </Card>
      </div>
    )
  }

  const meta = caseFile?.caseMeta ?? {}
  const entries = caseFile?.entries ?? []
  const milestones = caseFile?.milestones ?? []
  const fileBasePath = apiBase + '/' + id + '/case-file'
  const merged = [
    ...milestones.map((m, idx) => ({
      id: 'm-' + idx + '-' + m.key,
      kind: 'milestone',
      sortAt: new Date(m.at).getTime(),
      title: m.title,
      at: m.at,
      note: m.note,
    })),
    ...entries
      .filter((e) => isAdmin || !e.hidden)
      .map((e) => ({
        id: 'e-' + e.id,
        kind: 'entry',
        sortAt: new Date(e.eventDate || e.createdAt).getTime(),
        entry: e,
      })),
  ].sort((a, b) => b.sortAt - a.sortAt)

  return (
    <div className="flex flex-col gap-4 max-w-3xl">
      <PageHead title="Full case history" sub={id} back={back} />
      <CaseMetaGrid meta={meta} />

      <Card className="p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="size-4 text-gold-text" />
            <p className="font-bold text-[15px]">Timeline</p>
          </div>
          <Pill tone="neutral" dot={false}>
            {merged.length} event{merged.length === 1 ? '' : 's'}
          </Pill>
        </div>
        {merged.length === 0 ? (
          <p className="text-[13px] text-muted">No history events yet.</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {merged.map((item) =>
              item.kind === 'milestone' ? (
                <div key={item.id} className="rounded-xl border border-line-soft bg-page px-3.5 py-2.5 flex flex-col gap-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold">{item.title}</span>
                    <span className="text-[11.5px] text-muted">{fmtDateTime(item.at)}</span>
                  </div>
                  {item.note ? <p className="text-[12.5px] text-text-2">{item.note}</p> : null}
                </div>
              ) : (
                <EntryRow
                  key={item.id}
                  e={item.entry}
                  isAdmin={isAdmin}
                  fileUrlLoader={fileUrlLoader}
                  fileBasePath={fileBasePath}
                  onPreview={setPreviewPath}
                />
              ),
            )}
          </div>
        )}
      </Card>

      <Modal open={!!previewPath} wide onClose={() => setPreviewPath(null)} title="Case file attachment">
        {previewPath ? <SecureImage load={fileUrlLoader} path={previewPath} alt="Case attachment" className="max-h-[75vh] w-auto mx-auto rounded-lg object-contain" /> : null}
      </Modal>
    </div>
  )
}

function EntryRow({ e, isAdmin, fileUrlLoader, fileBasePath, onPreview, onToggleHide }) {
  const path = fileBasePath + '/' + e.id + '/file'
  return (
    <div className={cx('rounded-xl border p-3.5 flex flex-col gap-2', e.hidden ? 'border-orange/40 bg-orange/5 opacity-80' : 'border-line bg-white')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Pill tone={STAGE_TONE[e.stage] ?? 'neutral'} dot={false}>
            {e.stage}
          </Pill>
          <span className="text-[12.5px] font-semibold">{e.authorName}</span>
          {e.hidden ? <Pill tone="orange">Hidden from client/advocate</Pill> : null}
        </div>
        <span className="text-[12px] text-muted">{fmtDate(e.eventDate)}</span>
      </div>

      <p className="text-[13.5px] text-text-2 whitespace-pre-wrap leading-relaxed">{e.summary}</p>

      {(e.nextHearingAt || e.caseNumber || e.courtName) ? (
        <div className="flex flex-wrap gap-3 text-[12px] text-muted">
          {e.nextHearingAt ? (
            <span className="inline-flex items-center gap-1 font-semibold text-gold-text">
              <Calendar className="size-3.5" /> Next hearing: {fmtDate(e.nextHearingAt)}
            </span>
          ) : null}
          {e.caseNumber ? <span>Case no: {e.caseNumber}</span> : null}
          {e.courtName ? <span>Court: {e.courtName}</span> : null}
        </div>
      ) : null}

      {e.hidden && isAdmin && e.hiddenReason ? <Note tone="orange">Hidden reason: {e.hiddenReason}</Note> : null}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        {e.hasFile ? (
          <button
            type="button"
            onClick={() => onPreview(path)}
            className="inline-flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 text-[12px] font-semibold hover:border-ink"
          >
            <SecureImage load={fileUrlLoader} path={path} alt="Attachment" className="size-8 rounded object-cover" />
            <FileText className="size-3.5 text-muted" />
            View attachment
          </button>
        ) : (
          <span className="text-[11px] text-muted">Logged {fmtDateTime(e.createdAt)}</span>
        )}
        {isAdmin && onToggleHide ? (
          <Button size="sm" variant="line" icon={e.hidden ? Eye : EyeOff} onClick={onToggleHide}>
            {e.hidden ? 'Restore' : 'Hide'}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

function AddCaseEntryDrawer({ stages, initialMeta, defaultStage, onClose, onSubmit }) {
  const [stage, setStage] = useState(defaultStage)
  const [eventDate, setEventDate] = useState(todayYmd())
  const [summary, setSummary] = useState('')
  const [nextHearingAt, setNextHearingAt] = useState('')
  const [courtName, setCourtName] = useState(initialMeta?.courtName ?? '')
  const [caseNumber, setCaseNumber] = useState(initialMeta?.caseNumber ?? '')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const valid = summary.trim().length >= 3
  const pick = (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    if (!VALID_IMG.test(f.type) || f.size > MAX_MB * 1024 * 1024) {
      setError('Choose a JPG, PNG or WebP photo up to ' + MAX_MB + ' MB')
      return
    }
    setError('')
    setFile(f)
  }

  const submit = async (e) => {
    e.preventDefault()
    if (busy || !valid) return
    setBusy(true)
    setError('')
    try {
      if (file) {
        const fd = uploadForm(file)
        fd.append('stage', stage)
        if (eventDate) fd.append('eventDate', eventDate)
        fd.append('summary', summary.trim())
        if (nextHearingAt) fd.append('nextHearingAt', nextHearingAt)
        if (courtName.trim()) fd.append('courtName', courtName.trim())
        if (caseNumber.trim()) fd.append('caseNumber', caseNumber.trim())
        await onSubmit(fd)
      } else {
        await onSubmit({
          stage,
          eventDate: eventDate || undefined,
          summary: summary.trim(),
          nextHearingAt: nextHearingAt || undefined,
          ...(courtName.trim() ? { courtName: courtName.trim() } : {}),
          ...(caseNumber.trim() ? { caseNumber: caseNumber.trim() } : {}),
        })
      }
    } catch (err) {
      setError(errText(err))
      setBusy(false)
    }
  }

  return (
    <Drawer open onClose={() => !busy && onClose()} title="Add hearing / progress update">
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <div className="flex flex-col gap-1.5">
          <p className="text-[13px] font-semibold text-text-2">Stage / update type</p>
          <div className="flex flex-wrap gap-1.5">
            {stages.map((s) => (
              <Chip key={s} active={stage === s} onClick={() => setStage(s)}>
                {s}
              </Chip>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Hearing / update date" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
          <Field label="Next hearing date (optional)" type="date" value={nextHearingAt} onChange={(e) => setNextHearingAt(e.target.value)} />
        </div>

        <Field
          label="What happened? (visible to client & admin)"
          as="textarea"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          maxLength={2000}
          placeholder="e.g. Bail argument completed; court ordered notice and fixed next date for reply."
        />

        <div className="grid grid-cols-2 gap-3">
          <Field label="Court / forum (optional)" value={courtName} onChange={(e) => setCourtName(e.target.value)} maxLength={120} placeholder="e.g. District Court Indore" />
          <Field label="Case / CNR no. (optional)" value={caseNumber} onChange={(e) => setCaseNumber(e.target.value)} maxLength={60} placeholder="e.g. CR/142/2026" />
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-line-strong p-3">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold">Order / filing photo (optional)</p>
            <p className="text-[12px] text-muted truncate">{file ? file.name : 'JPG, PNG or WebP (max 5 MB)'}</p>
          </div>
          <label className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong px-3 h-9 text-[12.5px] font-semibold cursor-pointer hover:border-ink shrink-0">
            <Upload className="size-3.5" /> {file ? 'Change' : 'Attach'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pick} />
          </label>
        </div>

        {error ? <Note tone="orange">{error}</Note> : null}
        <Button type="submit" size="lg" loading={busy} disabled={!valid}>
          Save update to case file
        </Button>
      </form>
    </Drawer>
  )
}

function CaseMetaGrid({ meta }) {
  if (!meta.partyName && !meta.courtName && !meta.caseNumber && !meta.prevHearingAt && !meta.nextHearingAt && !meta.caseStatus) return null
  return (
    <div className="grid sm:grid-cols-3 gap-2.5 rounded-xl bg-surface p-3.5 border border-line-soft">
      {meta.partyName ? (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Party name</p>
          <p className="text-[13.5px] font-semibold mt-0.5">{meta.partyName}</p>
        </div>
      ) : null}
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Case / CNR no.</p>
        <p className="text-[13.5px] font-semibold font-mono mt-0.5">{meta.caseNumber || '—'}</p>
      </div>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Court / Forum</p>
        <p className="text-[13.5px] font-semibold mt-0.5">{meta.courtName || '—'}</p>
      </div>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Previous date</p>
        <p className="text-[13.5px] font-semibold mt-0.5">{meta.prevHearingAt ? fmtDate(meta.prevHearingAt) : '—'}</p>
      </div>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Next date</p>
        <p className={cx('text-[13.5px] font-bold mt-0.5 flex items-center gap-1', meta.nextHearingAt ? 'text-gold-text' : '')}>
          {meta.nextHearingAt ? <Calendar className="size-3.5" /> : null}
          {meta.nextHearingAt ? fmtDate(meta.nextHearingAt) : 'Not scheduled'}
        </p>
      </div>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Court status</p>
        <p className="text-[13.5px] font-semibold mt-0.5">{meta.caseStatus || '—'}</p>
      </div>
    </div>
  )
}

export function EditMetaDrawer({ caseId, meta, onClose, onSave, title = 'Edit case details' }) {
  const [partyName, setPartyName] = useState(meta?.partyName ?? '')
  const [courtName, setCourtName] = useState(meta?.courtName ?? '')
  const [caseNumber, setCaseNumber] = useState(meta?.caseNumber ?? '')
  const [prevHearingAt, setPrevHearingAt] = useState(toYmd(meta?.prevHearingAt))
  const [nextHearingAt, setNextHearingAt] = useState(toYmd(meta?.nextHearingAt))
  const [caseStatus, setCaseStatus] = useState(meta?.caseStatus ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await onSave({
        partyName: partyName.trim(),
        courtName: courtName.trim(),
        caseNumber: caseNumber.trim(),
        prevHearingAt: prevHearingAt ? prevHearingAt : null,
        nextHearingAt: nextHearingAt ? nextHearingAt : null,
        caseStatus: caseStatus.trim(),
      })
    } catch (err) {
      setError(errText(err))
      setBusy(false)
    }
  }

  return (
    <Drawer open onClose={() => !busy && onClose()} title={title}>
      <form className="flex flex-col gap-4" onSubmit={save}>
        {caseId ? (
          <div className="rounded-xl bg-surface px-3.5 py-2.5 border border-line-soft flex items-center justify-between">
            <span className="text-[12px] font-semibold text-muted">Unique Case ID</span>
            <span className="text-[14px] font-extrabold font-mono">{caseId}</span>
          </div>
        ) : null}
        <Field label="Party name" value={partyName} onChange={(e) => setPartyName(e.target.value)} maxLength={140} placeholder="e.g. Rakesh Kumar vs. State of MP" />
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Case / CNR number" value={caseNumber} onChange={(e) => setCaseNumber(e.target.value)} maxLength={60} placeholder="e.g. MCRC/1024/2026" />
          <Field label="Court / forum" value={courtName} onChange={(e) => setCourtName(e.target.value)} maxLength={120} placeholder="e.g. Indore District Court" />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Previous date" type="date" value={prevHearingAt} onChange={(e) => setPrevHearingAt(e.target.value)} />
          <Field label="Next date" type="date" value={nextHearingAt} onChange={(e) => setNextHearingAt(e.target.value)} />
        </div>
        <div>
          <p className="text-[12.5px] font-semibold text-text-2 mb-2">Court status</p>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {CASE_DIARY_STATUSES.map((s) => (
              <Chip key={s} active={caseStatus === s} onClick={() => setCaseStatus(caseStatus === s ? '' : s)}>
                {s}
              </Chip>
            ))}
          </div>
          <Field value={caseStatus} onChange={(e) => setCaseStatus(e.target.value)} maxLength={60} placeholder="Or type custom status" />
        </div>
        {error ? <Note tone="orange">{error}</Note> : null}
        <Button type="submit" size="lg" loading={busy}>
          Save case details
        </Button>
      </form>
    </Drawer>
  )
}

function VisibilityModal({ entry, onClose, onConfirm }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e) => {
    e.preventDefault()
    if (busy || reason.trim().length < 5) return
    setBusy(true)
    setError('')
    try {
      await onConfirm(reason.trim())
    } catch (err) {
      setError(errText(err))
      setBusy(false)
    }
  }
  return (
    <Modal open onClose={() => !busy && onClose()} title={entry.hidden ? 'Restore case entry?' : 'Hide case entry?'}>
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <p className="text-[13.5px] text-text-2">
          {entry.hidden
            ? 'This will make the entry visible again to the client and advocate.'
            : 'The entry remains preserved in the admin audit record, but is hidden from the client and advocate.'}
        </p>
        <Field label="Reason (audited, min 5 chars)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
        {error ? <Note tone="orange">{error}</Note> : null}
        <Button type="submit" variant={entry.hidden ? 'ink' : 'danger'} loading={busy} disabled={reason.trim().length < 5}>
          {entry.hidden ? 'Restore entry' : 'Hide entry'}
        </Button>
      </form>
    </Modal>
  )
}
