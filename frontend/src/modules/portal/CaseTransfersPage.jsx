import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeftRight, Upload, XCircle } from 'lucide-react'
import { Button, Card, Chip, Field, Modal, Note, PageLoader, Pill, Select, useToast } from '@/components/ui'
import SecureImage from '@/components/SecureImage'
import { allDistricts, categoryOf, REQ_LANGS, STATES, withValue } from '@/lib/catalog'
import { errText, uploadForm, userApi, userFileUrl } from '@/lib/api'
import { useLive } from '@/lib/live'
import { dateShort, phonePretty, time } from '@/lib/format'
import { PageHead } from './common'

const MAX_FILES = 5
const MAX_MB = 5
const VALID_IMG = /^image\/(jpeg|png|webp)$/

const TRANSFER_STATUS = {
  pending_review: ['Pending admin review', 'orange'],
  approved: ['Approved', 'green'],
  rejected: ['Not approved', 'red'],
  cancelled: ['Cancelled', 'neutral'],
}

const when = (d) => (d ? dateShort(new Date(d).getTime()) + ', ' + time(new Date(d).getTime()) : '')

/**
 * Shared Case Transfer page for Client Portal (/app/transfers) and Advocate Portal (/advocate/transfers).
 * Supports both:
 *  - External / outside court cases (sent to Admin -> Client linked on approval)
 *  - Existing active Vakeel Bhai cases (Advocate handoff or Client advocate-switch request)
 */
export function CaseTransfersPage({ role, meta, me }) {
  const toast = useToast()
  const [params] = useSearchParams()
  const preSource = params.get('source') || ''
  const isAdv = role === 'advocate'
  const apiBase = isAdv ? '/advocate/transfers' : '/client/transfers'
  const reqBase = isAdv ? '/advocate/cases' : '/app/requests'

  const [list, setList] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [eligibleCases, setEligibleCases] = useState([])
  const [previewPath, setPreviewPath] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [trRes, reqRes] = await Promise.all([
        userApi(apiBase),
        userApi(isAdv ? '/advocate/cases?tab=active' : '/client/requests?tab=active'),
      ])
      setList(trRes.data)
      const allowed = isAdv ? ['accepted', 'quoted', 'paid'] : ['assigned', 'quoted', 'paid']
      setEligibleCases((reqRes.data ?? []).filter((x) => allowed.includes(x.status)))
      setError('')
    } catch (e) {
      setError(errText(e))
    } finally {
      setLoading(false)
    }
  }, [apiBase, isAdv])

  useEffect(() => {
    load()
  }, [load])

  useLive('user', { 'transfer:update': load, reconnect: load })

  const categories = useMemo(
    () => (meta?.categories?.length ? meta.categories : [{ key: 'criminal', name: 'Criminal' }, { key: 'civil', name: 'Civil & property' }]),
    [meta?.categories],
  )
  const districts = useMemo(() => (meta?.districts?.length ? meta.districts : allDistricts(STATES)), [meta?.districts])

  const [kind, setKind] = useState(preSource ? 'existing' : 'external')
  const [sourceNumber, setSourceNumber] = useState(preSource)
  const [f, setF] = useState({
    clientName: '',
    clientPhone: '',
    clientEmail: '',
    category: categories[0]?.key || 'criminal',
    district: me?.district || me?.city || districts[0] || 'Indore',
    language: 'Hindi',
    courtName: '',
    caseNumber: '',
    currentStage: '',
    summary: '',
    transferReason: '',
  })
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (preSource) {
      setKind('existing')
      setSourceNumber(preSource)
    }
  }, [preSource])

  const pickFiles = (e) => {
    const picked = [...(e.target.files ?? [])]
    e.target.value = ''
    for (const file of picked) {
      if (!VALID_IMG.test(file.type) || file.size > MAX_MB * 1024 * 1024) {
        toast('Choose JPG, PNG or WebP images up to ' + MAX_MB + ' MB', 'red')
        continue
      }
      setFiles((prev) => (prev.length >= MAX_FILES ? prev : [...prev, file]))
    }
  }

  const valid =
    f.transferReason.trim().length >= 5 &&
    (kind === 'existing'
      ? /^VB-\d{4,9}$/.test(sourceNumber)
      : (!isAdv || (f.clientName.trim().length >= 2 && /^[6-9]\d{9}$/.test(f.clientPhone))) &&
        f.summary.trim().length >= 15 &&
        !!f.category &&
        !!f.district)

  const submit = async (e) => {
    e.preventDefault()
    if (busy || !valid) return
    setBusy(true)
    try {
      const body =
        kind === 'existing'
          ? {
              kind: 'existing',
              sourceRequestNumber: sourceNumber,
              currentStage: f.currentStage.trim(),
              transferReason: f.transferReason.trim(),
            }
          : {
              kind: 'external',
              ...(isAdv
                ? {
                    clientName: f.clientName.trim(),
                    clientPhone: f.clientPhone,
                    clientEmail: f.clientEmail.trim(),
                  }
                : {}),
              category: f.category,
              district: f.district,
              language: f.language,
              courtName: f.courtName.trim(),
              caseNumber: f.caseNumber.trim(),
              currentStage: f.currentStage.trim(),
              summary: f.summary.trim(),
              transferReason: f.transferReason.trim(),
            }

      const created = (await userApi(apiBase, { method: 'POST', body })).data
      let failed = 0
      for (const file of files) {
        try {
          await userApi(apiBase + '/' + created.id + '/attachments', { method: 'POST', body: uploadForm(file) })
        } catch {
          failed++
        }
      }
      if (failed > 0) {
        toast('Transfer created, but ' + failed + ' attachment(s) could not be uploaded.', 'orange')
      } else {
        toast('Case transfer sent to admin for review', 'green')
      }
      setFiles([])
      setF((prev) => ({
        ...prev,
        clientName: '',
        clientPhone: '',
        clientEmail: '',
        courtName: '',
        caseNumber: '',
        currentStage: '',
        summary: '',
        transferReason: '',
      }))
      if (kind === 'existing') setSourceNumber('')
      load()
    } catch (err) {
      toast(errText(err), 'red')
    } finally {
      setBusy(false)
    }
  }

  const cancelTransfer = async (id) => {
    try {
      await userApi(apiBase + '/' + id + '/cancel', { method: 'POST' })
      toast('Transfer cancelled', 'green')
      load()
    } catch (err) {
      toast(errText(err), 'red')
    }
  }

  return (
    <div className="flex flex-col gap-5 max-w-5xl">
      <PageHead
        title="Case transfer"
        sub={
          isAdv
            ? 'Send an external client case or hand off one of your active cases to our admin team for verification and reassignment.'
            : 'Transfer an ongoing outside court case to a verified Vakeel Bhai advocate, or request a change on an active case.'
        }
      />

      {loading && !list ? (
        <PageLoader />
      ) : error && !list ? (
        <Note tone="orange">
          {error}{' '}
          <button type="button" onClick={load} className="font-bold underline ml-1">
            Retry
          </button>
        </Note>
      ) : list?.length ? (
        <div className="flex flex-col gap-2.5">
          <p className="font-bold">Your case transfers</p>
          {list.map((t) => {
            const st = TRANSFER_STATUS[t.status] ?? [t.status, 'neutral']
            const cat = categoryOf(t.category)
            return (
              <Card key={t.id} className="p-4 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ArrowLeftRight className="size-4 text-gold-text" />
                    <span className="font-bold text-[14px]">
                      {t.id} · {t.kind === 'external' ? 'External case' : 'Case ' + t.sourceRequestNumber}
                    </span>
                  </div>
                  <Pill tone={st[1]}>{st[0]}</Pill>
                </div>
                <p className="text-[13px] text-text-2">
                  {cat.short} · {t.district}
                  {t.caseNumber ? ' · ' + t.caseNumber : ''}
                  {t.courtName ? ' · ' + t.courtName : ''}
                </p>
                {isAdv ? (
                  <p className="text-[12.5px] text-muted">
                    Client: {t.clientName} (+91 {phonePretty(t.clientPhone)})
                  </p>
                ) : t.initiatedByRole === 'advocate' ? (
                  <p className="text-[12.5px] text-muted">Transferred for you by Adv. {t.initiatedByName}</p>
                ) : null}
                <p className="text-[13px] text-text-2">{t.transferReason}</p>
                {t.rejectionReason ? <Note tone="orange">Reason: {t.rejectionReason}</Note> : null}
                {t.adminNote ? <Note tone="neutral">Admin note: {t.adminNote}</Note> : null}
                {t.docs?.length ? (
                  <div className="flex flex-wrap gap-2">
                    {t.docs.map((d) => {
                      const p = apiBase + '/' + t.id + '/attachments/' + d.id
                      return (
                        <button key={d.id} type="button" onClick={() => setPreviewPath(p)} className="rounded-lg overflow-hidden border border-line hover:border-ink">
                          <SecureImage load={userFileUrl} path={p} alt="Attachment" className="size-14 object-cover" />
                        </button>
                      )
                    })}
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px] text-muted">
                  <span>{when(t.createdAt)}</span>
                  <div className="flex gap-2">
                    {t.status === 'approved' && t.convertedRequestNumber && (!isAdv || t.kind === 'existing') ? (
                      <Link to={reqBase + '/' + t.convertedRequestNumber} className="font-semibold text-gold-text hover:underline">
                        Open {t.convertedRequestNumber} ›
                      </Link>
                    ) : null}
                    {t.status === 'approved' && isAdv && t.kind === 'external' && t.convertedRequestNumber ? (
                      <span className="font-semibold text-green">Onboarded as {t.convertedRequestNumber}</span>
                    ) : null}
                    {t.status === 'pending_review' ? (
                      <Button size="sm" variant="line" icon={XCircle} onClick={() => cancelTransfer(t.id)}>
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      ) : null}

      <form onSubmit={submit} className="card p-5 flex flex-col gap-4">
        <p className="font-bold text-[16px]">{isAdv ? 'Submit a case for transfer' : 'Request a case transfer'}</p>

        <div className="flex flex-wrap gap-2">
          <Chip active={kind === 'external'} onClick={() => setKind('external')}>
            {isAdv ? 'New / external client case' : 'Ongoing outside court case'}
          </Chip>
          <Chip active={kind === 'existing'} onClick={() => setKind('existing')}>
            {isAdv ? 'Active Vakeel Bhai case' : 'Switch advocate on active case'}
          </Chip>
        </div>

        {kind === 'existing' ? (
          eligibleCases.length === 0 ? (
            <Note tone="neutral">No active accepted, quoted or paid cases eligible for transfer right now.</Note>
          ) : (
            <>
              <Select
                label="Select active case"
                value={sourceNumber}
                onChange={(e) => setSourceNumber(e.target.value)}
                options={[
                  { value: '', label: 'Choose a case…' },
                  ...eligibleCases.map((c) => ({
                    value: c.id,
                    label: c.id + ' · ' + categoryOf(c.category).short + ' (' + c.status + ')',
                  })),
                ]}
              />
              <Field label="Current stage (optional)" value={f.currentStage} onChange={(e) => setF({ ...f, currentStage: e.target.value })} maxLength={80} placeholder="e.g. Arguments / Evidence" />
            </>
          )
        ) : (
          <>
            {isAdv ? (
              <div className="grid sm:grid-cols-3 gap-3">
                <Field label="Client full name" value={f.clientName} onChange={(e) => setF({ ...f, clientName: e.target.value })} maxLength={80} placeholder="Client name" />
                <Field label="Client mobile" value={f.clientPhone} onChange={(e) => setF({ ...f, clientPhone: e.target.value.replace(/\D/g, '') })} maxLength={10} placeholder="10-digit mobile" />
                <Field label="Client email (optional)" type="email" value={f.clientEmail} onChange={(e) => setF({ ...f, clientEmail: e.target.value })} maxLength={120} placeholder="Optional" />
              </div>
            ) : null}

            <div className="grid sm:grid-cols-3 gap-3">
              <Select label="Legal category" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} options={categories.map((c) => ({ value: c.key, label: c.name }))} />
              <Select label="Court district" value={f.district} onChange={(e) => setF({ ...f, district: e.target.value })} options={withValue(districts, f.district)} />
              <Select label="Preferred language" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })} options={REQ_LANGS} />
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Court / forum (optional)" value={f.courtName} onChange={(e) => setF({ ...f, courtName: e.target.value })} maxLength={120} placeholder="e.g. Indore District Court" />
              <Field label="Case / CNR no. (optional)" value={f.caseNumber} onChange={(e) => setF({ ...f, caseNumber: e.target.value })} maxLength={60} placeholder="e.g. CR/142/2026" />
              <Field label="Current stage (optional)" value={f.currentStage} onChange={(e) => setF({ ...f, currentStage: e.target.value })} maxLength={80} placeholder="e.g. Notice / Evidence" />
            </div>

            <Field
              label="Case summary & background"
              as="textarea"
              value={f.summary}
              onChange={(e) => setF({ ...f, summary: e.target.value })}
              maxLength={1500}
              placeholder="Describe the matter, parties, and work already done (min 15 characters)"
            />
          </>
        )}

        <Field
          label="Reason for transfer"
          as="textarea"
          value={f.transferReason}
          onChange={(e) => setF({ ...f, transferReason: e.target.value })}
          maxLength={500}
          placeholder={isAdv ? 'e.g. Outstation court jurisdiction / conflict / workload' : 'e.g. Want another advocate for this district or matter'}
        />

        <div className="rounded-xl border border-dashed border-line-strong p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[13px] font-semibold">Case papers / orders (optional, up to {MAX_FILES})</p>
              <p className="text-[12px] text-muted">JPG, PNG or WebP (max {MAX_MB} MB each)</p>
            </div>
            <label className={'inline-flex items-center gap-1.5 rounded-xl border border-line-strong px-3 h-9 text-[12.5px] font-semibold ' + (files.length >= MAX_FILES ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer hover:border-ink')}>
              <Upload className="size-3.5" /> Add photo
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={files.length >= MAX_FILES} onChange={pickFiles} />
            </label>
          </div>
          {files.length ? (
            <div className="flex flex-wrap gap-2">
              {files.map((file, i) => (
                <span key={i} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface text-[12px]">
                  {file.name}
                  <button type="button" onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))} className="text-muted hover:text-red">
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <Note tone="neutral">
          {isAdv
            ? 'Our admin team verifies these details before onboarding the client and assigning a verified advocate. Handover only — standard fees apply to the receiving advocate.'
            : 'Our admin team reviews your transfer request and assigns an appropriate verified advocate.'}
        </Note>

        <Button type="submit" size="lg" loading={busy} disabled={!valid}>
          Send to admin for review
        </Button>
      </form>

      <Modal open={!!previewPath} wide onClose={() => setPreviewPath(null)} title="Transfer attachment">
        {previewPath ? <SecureImage load={userFileUrl} path={previewPath} alt="Attachment" className="max-h-[75vh] w-auto mx-auto rounded-lg object-contain" /> : null}
      </Modal>
    </div>
  )
}
