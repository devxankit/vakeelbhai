import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { MessageCircle } from 'lucide-react'
import { BillRow, Button, Card, Chip, Field, Note, PageLoader, Pill, Select, Timeline, useToast } from '@/components/ui'
import { errText, uploadForm, userApi } from '@/lib/api'
import { useLive } from '@/lib/live'
import { useGatewayPay } from '@/lib/pay'
import { inr } from '@/lib/money'
import { dateShort, time } from '@/lib/format'
import { PageHead } from './common'
import { ChecklistDetailCard, ChecklistStager, useDynamicChecklist } from './DocChecklist'

const when = (d) => (d ? dateShort(new Date(d).getTime()) + ', ' + time(new Date(d).getTime()) : '')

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

const REGIME_OPTIONS = [
  { value: 'unsure', label: 'Let our CA suggest the best option' },
  { value: 'new', label: 'New tax regime' },
  { value: 'old', label: 'Old tax regime (with deductions)' },
]

export function ItrFilingPage({ meta, acct }) {
  const nav = useNavigate()
  const toast = useToast()
  const [list, setList] = useState(null)
  const [listMeta, setListMeta] = useState(null)
  const [listError, setListError] = useState('')
  const [loadingList, setLoadingList] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const pagesLoaded = useRef(1)
  const [reloadTick, setReloadTick] = useState(0)

  const reloadList = useCallback(() => setReloadTick((t) => t + 1), [])

  useEffect(() => {
    let alive = true
    setLoadingList(true)
    const count = Math.min(100, pagesLoaded.current * 20)
    userApi('/client/itr-filings?limit=' + count + '&page=1')
      .then((r) => {
        if (!alive) return
        setList(r.data)
        setListMeta(r.meta ?? null)
        setListError('')
      })
      .catch((e) => alive && setListError(errText(e)))
      .finally(() => alive && setLoadingList(false))
    return () => {
      alive = false
    }
  }, [reloadTick])

  const loadMore = async () => {
    if (!listMeta || listMeta.page >= listMeta.pages || loadingMore) return
    setLoadingMore(true)
    const nextPage = listMeta.page + 1
    try {
      const r = await userApi('/client/itr-filings?limit=20&page=' + nextPage)
      pagesLoaded.current = Math.max(pagesLoaded.current, nextPage)
      setList((prev) => {
        const map = new Map((prev ?? []).map((x) => [x.id, x]))
        for (const item of r.data) map.set(item.id, item)
        return [...map.values()]
      })
      setListMeta(r.meta ?? null)
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setLoadingMore(false)
    }
  }

  useLive('user', { 'itr:update': reloadList, reconnect: reloadList })

  const cfg = meta?.itrConfig ?? {}
  const maxDocs = meta?.documentMaxCount ?? 15
  const years = useMemo(() => (cfg.assessmentYears?.length ? cfg.assessmentYears : ['2026-27', '2025-26', '2024-25']), [cfg.assessmentYears])
  const filingTypes = useMemo(() => (cfg.filingTypes?.length ? cfg.filingTypes : ['Salaried / Pension (ITR-1)', 'Capital Gains / Multiple Properties (ITR-2)', 'Business / Profession (ITR-3)', 'Presumptive Business / Freelancer (ITR-4)', 'Other / Not sure']), [cfg.filingTypes])
  const incomeSources = useMemo(() => (cfg.incomeSources?.length ? cfg.incomeSources : ['Salary', 'Business / Profession', 'House Property', 'Capital Gains', 'Freelance / Consultancy', 'Other Income']), [cfg.incomeSources])
  const incomeRanges = useMemo(() => (cfg.incomeRanges?.length ? cfg.incomeRanges : ['Below ₹2.5 Lakh', '₹2.5 Lakh – ₹5 Lakh', '₹5 Lakh – ₹10 Lakh', '₹10 Lakh – ₹25 Lakh', 'Above ₹25 Lakh']), [cfg.incomeRanges])

  const { items: docItems, loading: docsLoading, error: docsError, reload: reloadDocs } = useDynamicChecklist('itr', meta?.documentRequirements?.itr ?? [])

  const [f, setF] = useState(() => ({
    assessmentYear: years[0],
    filingType: filingTypes[0],
    applicantName: acct?.user?.name ?? '',
    pan: '',
    contactPhone: acct?.user?.phone ?? '',
    contactEmail: acct?.user?.email ?? '',
    incomeSources: [incomeSources[0]],
    annualIncomeRange: incomeRanges[1] ?? incomeRanges[0],
    taxRegime: 'unsure',
    note: '',
  }))
  const [staged, setStaged] = useState({})
  const [extraFiles, setExtraFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const draftIdRef = useRef('')
  const uploadedFilesRef = useRef(new Set())

  const toggleSource = (s) =>
    setF((prev) => ({
      ...prev,
      incomeSources: prev.incomeSources.includes(s) ? prev.incomeSources.filter((x) => x !== s) : [...prev.incomeSources, s],
    }))

  const requiredDocs = docItems.filter((d) => d.required)
  const missingReq = requiredDocs.filter((d) => !staged[d.key]?.file)
  const stagedChecklistUploads = docItems.filter((d) => staged[d.key]?.file)
  const totalUploads = stagedChecklistUploads.length + extraFiles.length
  const overLimit = totalUploads > maxDocs

  const formValid =
    f.applicantName.trim().length >= 2 &&
    /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(f.pan) &&
    /^[6-9]\d{9}$/.test(f.contactPhone) &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.contactEmail.trim()) &&
    f.incomeSources.length >= 1 &&
    !docsLoading &&
    !docsError &&
    !overLimit &&
    missingReq.length === 0

  const submit = async (e) => {
    e.preventDefault()
    if (busy || !formValid) return
    setBusy(true)
    try {
      let app = null
      if (!draftIdRef.current) {
        app = (
          await userApi('/client/itr-filings', {
            method: 'POST',
            body: {
              assessmentYear: f.assessmentYear,
              filingType: f.filingType,
              applicantName: f.applicantName.trim(),
              pan: f.pan,
              contactPhone: f.contactPhone,
              contactEmail: f.contactEmail.trim(),
              incomeSources: f.incomeSources,
              annualIncomeRange: f.annualIncomeRange,
              taxRegime: f.taxRegime,
              note: f.note.trim(),
            },
          })
        ).data
        draftIdRef.current = app.id
      }
      const appId = draftIdRef.current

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
          await userApi('/client/itr-filings/' + appId + '/documents', { method: 'POST', body: fd })
          uploadedFilesRef.current.add(u.token)
        } catch {
          uploadFailed++
        }
      }
      if (uploadFailed > 0) {
        toast(uploadFailed + ' file(s) failed to upload. Please fix or retry before submitting.', 'orange')
        setBusy(false)
        reloadList()
        return
      }
      if (app?.status === 'draft' || docItems.some((d) => d.required)) {
        try {
          await userApi('/client/itr-filings/' + appId + '/submit', { method: 'POST' })
        } catch (subErr) {
          if (subErr?.code !== 'ALREADY_SUBMITTED') throw subErr
        }
      }
      draftIdRef.current = ''
      uploadedFilesRef.current.clear()
      nav('/app/itr/' + appId)
    } catch (err) {
      toast(errText(err), 'red')
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5 max-w-3xl">
      <PageHead title="ITR filing" sub="File your Income Tax Return with our CA & tax team. You see the fee before we proceed and track every step here." />

      {loadingList && !list ? (
        <PageLoader />
      ) : listError && !list?.length ? (
        <Note tone="orange">
          {listError}{' '}
          <button type="button" onClick={reloadList} className="font-bold underline ml-1">
            Retry
          </button>
        </Note>
      ) : list?.length ? (
        <div className="flex flex-col gap-2.5">
          <p className="font-bold">Your ITR applications</p>
          {listError ? <Note tone="orange">{listError}</Note> : null}
          {list.map((g) => (
            <Link key={g.id} to={'/app/itr/' + g.id} className="card p-4 flex items-center gap-3 hover:border-line-strong">
              <span className="flex-1 min-w-0">
                <span className="block font-bold text-[14px]">{g.id} · AY {g.assessmentYear}</span>
                <span className="block text-[12px] text-muted truncate">{g.pan} · {g.filingType}</span>
              </span>
              {g.fee && g.fee.total > 0 && !g.paid && g.status !== 'closed' ? <Pill tone="gold">Pay {inr(g.fee.total)}</Pill> : null}
              {g.feeWaived && g.status !== 'closed' ? <Pill tone="green">Fee waived</Pill> : null}
              <Pill tone={ITR_STATUS[g.status]?.[1] ?? 'neutral'}>{ITR_STATUS[g.status]?.[0] ?? g.status}</Pill>
            </Link>
          ))}
          {listMeta && listMeta.page < listMeta.pages ? (
            <Button variant="line" size="sm" loading={loadingMore} onClick={loadMore} className="self-center">
              Load more
            </Button>
          ) : null}
        </div>
      ) : null}

      <form onSubmit={submit} className="card p-5 flex flex-col gap-4">
        <p className="font-bold text-[16px]">New ITR application</p>

        <div className="grid sm:grid-cols-2 gap-3">
          <Select label="Assessment year (AY)" value={f.assessmentYear} onChange={(e) => setF({ ...f, assessmentYear: e.target.value })} options={years.map((y) => ({ value: y, label: 'AY ' + y }))} />
          <Select label="Filing category" value={f.filingType} onChange={(e) => setF({ ...f, filingType: e.target.value })} options={filingTypes} />
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Applicant full name" value={f.applicantName} onChange={(e) => setF({ ...f, applicantName: e.target.value })} maxLength={120} placeholder="As per PAN card" />
          <Field label="PAN number" value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '') })} maxLength={10} placeholder="10-character PAN (e.g. ABCDE1234F)" />
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Contact mobile number" value={f.contactPhone} onChange={(e) => setF({ ...f, contactPhone: e.target.value.replace(/\D/g, '') })} maxLength={10} placeholder="10-digit mobile" />
          <Field label="Contact email ID" type="email" value={f.contactEmail} onChange={(e) => setF({ ...f, contactEmail: e.target.value })} maxLength={120} placeholder="For filing updates & acknowledgement" />
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-semibold text-text-2">Sources of income</p>
          <div className="flex flex-wrap gap-2">
            {incomeSources.map((s) => (
              <Chip key={s} active={f.incomeSources.includes(s)} onClick={() => toggleSource(s)}>
                {s}
              </Chip>
            ))}
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <Select label="Approximate annual income" value={f.annualIncomeRange} onChange={(e) => setF({ ...f, annualIncomeRange: e.target.value })} options={incomeRanges} />
          <Select label="Preferred tax regime" value={f.taxRegime} onChange={(e) => setF({ ...f, taxRegime: e.target.value })} options={REGIME_OPTIONS} />
        </div>

        <Field label="Deductions, TDS or additional notes (optional)" as="textarea" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={1000} placeholder="e.g. 80C / home loan interest, multiple employers, crypto/capital gains" />

        <ChecklistStager
          items={docItems}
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

        {overLimit ? (
          <Note tone="orange">You can upload at most {maxDocs} documents. Remove extra files to submit.</Note>
        ) : missingReq.length > 0 && !docsLoading ? (
          <p className="text-[12.5px] text-muted">Attach required documents ({missingReq.map((d) => d.name).join(', ')}) to submit.</p>
        ) : null}

        <Button type="submit" size="lg" loading={busy} disabled={!formValid}>
          {draftIdRef.current ? 'Retry upload & submit' : 'Submit ITR application'}
        </Button>
      </form>
    </div>
  )
}

export function ItrFilingDetailPage({ meta }) {
  const { id } = useParams()
  const toast = useToast()
  const { data: g, error, reload } = useItrDetailApi(id)
  const { pay, dialog } = useGatewayPay()
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [paying, setPaying] = useState(false)
  const [previewDoc, setPreviewDoc] = useState(null)

  useLive('user', { 'itr:update': (p) => p.number === id && reload(), reconnect: reload })

  if (error) {
    return (
      <Card className="p-6 flex flex-col items-start gap-3">
        <p className="font-bold">Could not load this ITR application</p>
        <p className="text-[14px] text-muted">{error}</p>
        <Button size="sm" variant="line" onClick={reload}>Try again</Button>
      </Card>
    )
  }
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
      await userApi('/client/itr-filings/' + id + '/documents', { method: 'POST', body: fd })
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
      await userApi('/client/itr-filings/' + id + '/documents/' + docId, { method: 'DELETE' })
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
      await userApi('/client/itr-filings/' + id + '/submit', { method: 'POST' })
      toast('Application submitted for review.', 'green')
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
      const co = (await userApi('/client/itr-filings/' + id + '/checkout', { method: 'POST' })).data
      await pay(co, { description: 'ITR filing ' + id })
      toast('Paid. Our team will proceed with filing.', 'green')
      reload()
    } catch (err) {
      if (err.code !== 'CANCELLED') toast(errText(err), 'red')
    } finally {
      setPaying(false)
    }
  }

  const isDraft = g.status === 'draft'
  const closed = g.status === 'closed'
  const filed = g.status === 'filed' || !!g.filedRef
  const reviewed = !!(g.fee || g.paid || filed || ['in_review', 'documents_needed', 'fee_pending', 'paid', 'processing'].includes(g.status))
  const st = ITR_STATUS[g.status] ?? [g.status, 'neutral']
  const adminNotes = (g.events ?? []).filter((e) => e.note && !['requested', 'draft'].includes(e.status))
  const missingCount = g.missingRequiredDocs?.length ?? 0
  const docsBlocked = missingCount > 0 && !g.docOverride
  const canDeleteDocs = !g.paid && !['paid', 'processing', 'filed', 'closed'].includes(g.status)

  return (
    <div className="flex flex-col gap-4 max-w-2xl">
      <PageHead back="/app/itr" title={g.id + ' · AY ' + g.assessmentYear} sub={g.pan + ' · ' + g.filingType} right={<Pill tone={st[1]}>{st[0]}</Pill>} />

      {isDraft ? (
        <Card className="p-4 flex flex-col gap-3 border-orange/40 bg-orange/5">
          <p className="font-bold text-[14px]">Draft application — not submitted yet</p>
          <p className="text-[13px] text-text-2">
            {missingCount > 0
              ? 'Upload remaining required documents (' + g.missingRequiredDocs.map((m) => m.name).join(', ') + ') below to submit.'
              : 'All required documents are uploaded. Submit now so our team can review your ITR.'}
          </p>
          <Button size="md" loading={submitting} disabled={missingCount > 0} onClick={submitDraft} className="self-start">
            Submit application
          </Button>
        </Card>
      ) : null}

      {g.status === 'documents_needed' ? <Note tone="orange">Our team needs more documents. Upload or replace them below, or check the chat.</Note> : null}

      {g.fee && g.fee.total > 0 && !g.paid && !closed && !isDraft ? (
        <Card className="p-5 flex flex-col gap-2.5 border-ink border-[1.5px]">
          <p className="font-bold">Service fee</p>
          <BillRow label="ITR filing fee" value={inr(g.fee.fee)} />
          <BillRow label={'GST ' + g.fee.gstPercent + '%'} value={inr(g.fee.gst)} />
          <BillRow label="To pay" value={inr(g.fee.total)} strong />
          <Button size="lg" loading={paying} disabled={docsBlocked} onClick={payFee}>
            Pay {inr(g.fee.total)}
          </Button>
          {docsBlocked ? <p className="text-[12px] text-red">Upload required documents before paying.</p> : null}
          {g.docOverride && missingCount > 0 ? <p className="text-[12px] text-muted">Document requirement overridden by team ({g.docOverride.reason}).</p> : null}
        </Card>
      ) : g.feeWaived && !closed ? (
        <Note tone="green">Fee waived — no payment required. Our team will proceed with your filing.</Note>
      ) : !g.fee && !closed && !isDraft ? (
        <Note tone="neutral">Awaiting admin fee quotation. We will notify you once the fee is set.</Note>
      ) : null}

      {g.filedRef ? (
        <Note>
          Filed. Acknowledgement number: <b>{g.filedRef}</b>
        </Note>
      ) : null}

      <Card className="p-5">
        <Timeline
          steps={[
            { title: isDraft ? 'Draft' : 'Requested', sub: when(g.createdAt), state: isDraft ? 'now' : 'done' },
            {
              title: 'Review & Documents',
              sub: g.status === 'documents_needed' ? 'More documents requested' : g.docs.length + ' document(s) attached',
              state: isDraft ? 'todo' : g.status === 'documents_needed' ? 'now' : reviewed || g.paid || filed ? 'done' : 'now',
            },
            {
              title: 'Fee & Payment',
              sub: g.feeWaived
                ? 'Fee waived (₹0)'
                : g.fee
                  ? inr(g.fee.total) + (g.paid ? ' · paid ' + when(g.paidAt) : g.refunded ? ' · refunded' : ' · to pay')
                  : 'Awaiting quotation',
              state: g.paid || g.feeWaived ? 'done' : g.fee && !closed && !isDraft ? 'now' : 'todo',
            },
            {
              title: closed && !g.filedRef ? 'Closed' : 'Processing & Filed',
              sub: g.filedRef ? 'Ack ' + g.filedRef : closed ? (g.refunded ? 'Fee refunded' : 'Closed') : g.status === 'processing' ? 'Preparing return' : undefined,
              state: filed || closed ? 'done' : g.paid || g.feeWaived ? 'now' : 'todo',
            },
          ]}
        />
      </Card>

      <Card className="p-5 flex flex-col gap-2">
        <p className="font-bold mb-1">Application details</p>
        <BillRow label="Applicant" value={g.applicantName} />
        <BillRow label="PAN" value={g.pan} />
        <BillRow label="Income sources" value={(g.incomeSources ?? []).join(', ') || '—'} />
        <BillRow label="Income range" value={g.annualIncomeRange} />
        <BillRow label="Mobile" value={'+91 ' + g.contactPhone} />
        <BillRow label="Email" value={g.contactEmail} />
      </Card>

      {adminNotes.length ? (
        <Card className="p-5 flex flex-col gap-2">
          <p className="font-bold">Updates & team comments</p>
          {adminNotes.map((e, i) => (
            <p key={i} className="text-[13px] py-1.5 border-t border-line-soft first:border-0">
              <span className="font-semibold">{ITR_STATUS[e.status]?.[0] ?? (e.status === 'paid' ? 'Paid' : e.status)}</span> · {when(e.at)} — {e.note}
            </p>
          ))}
        </Card>
      ) : null}

      <ChecklistDetailCard
        g={g}
        docBasePath={'/client/itr-filings/' + id + '/documents'}
        emptyText="Upload your PAN card, Form 16, bank passbook or supporting income documents."
        uploading={uploading}
        onUpload={uploadDoc}
        onDelete={canDeleteDocs ? deleteDoc : null}
        previewDoc={previewDoc}
        setPreviewDoc={setPreviewDoc}
        maxDocs={maxDocs}
      />

      {g.ticket ? (
        <Link to={'/app/help/' + g.ticket} className="card p-4 flex items-center gap-3 hover:border-line-strong">
          <MessageCircle className="size-5 text-gold-text" />
          <span className="flex-1 font-semibold text-[14px]">Chat with our ITR team</span>
          <span className="text-[12px] text-muted">{g.ticket}</span>
        </Link>
      ) : null}

      {dialog}
    </div>
  )
}

function useItrDetailApi(id) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)
  const lastId = useRef(id)
  useEffect(() => {
    let alive = true
    if (lastId.current !== id) {
      lastId.current = id
      setData(null)
    }
    userApi('/client/itr-filings/' + id)
      .then((r) => alive && (setData(r.data), setError('')))
      .catch((e) => alive && setError(errText(e)))
    return () => {
      alive = false
    }
  }, [id, tick])
  return { data, error, reload: () => setTick((t) => t + 1) }
}
