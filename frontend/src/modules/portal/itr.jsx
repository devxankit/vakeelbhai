import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Check, MessageCircle, Pencil, TriangleAlert } from 'lucide-react'
import { BillRow, Button, Card, Chip, Field, Note, PageLoader, Pill, Select, Timeline, useToast } from '@/components/ui'
import { CAPITAL_GAINS_LABEL, ITR_CAPITAL_GAINS_OPTIONS, evaluateItrEligibility } from '@/lib/itrEligibility'
import { errText, uploadForm, userApi } from '@/lib/api'
import { useLive } from '@/lib/live'
import { useGatewayPay } from '@/lib/pay'
import { inr } from '@/lib/money'
import { dateShort, time } from '@/lib/format'
import { CouponBox, PageHead } from './common'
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

function IncomeSourcesPicker({
  incomeSources,
  selected,
  onToggle,
  eligibility,
  assessmentYear,
  capitalGainsType,
  onCapitalGainsChange,
  onSelectFilingType,
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-[13px] font-semibold text-text-2">Sources of income</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Sources of income">
        {incomeSources.map((s) => {
          const active = selected.includes(s)
          return (
            <Chip key={s} active={active} onClick={() => onToggle(s)}>
              <span className="inline-flex items-center gap-1.5">
                {active ? <Check className="size-3.5 stroke-[2.5]" /> : null}
                <span>{s}</span>
              </span>
            </Chip>
          )
        })}
      </div>
      <p className="text-[12px] text-muted">Select all sources from which you earned income during the financial year.</p>

      {selected.length === 0 ? (
        <div className="flex items-start gap-2 rounded-xl border border-[#f3c7c2] bg-red-soft p-3 text-[13px] text-red font-medium" role="alert">
          <TriangleAlert className="size-4 shrink-0 mt-0.5" />
          <span>Select at least one income source before submitting.</span>
        </div>
      ) : null}

      {eligibility.needsCapitalGainsDetail ? (
        <div className="rounded-xl border border-line bg-surface-2/60 p-3 flex flex-col gap-2">
          <p className="text-[12.5px] font-semibold text-text-2">Capital Gains details (AY {assessmentYear})</p>
          <div className="flex flex-wrap gap-2">
            {ITR_CAPITAL_GAINS_OPTIONS.map((opt) => (
              <Chip key={opt.value} active={capitalGainsType === opt.value} onClick={() => onCapitalGainsChange(opt.value)}>
                {opt.label}
              </Chip>
            ))}
          </div>
        </div>
      ) : null}

      {!eligibility.eligible && eligibility.code === 'INCOMPATIBLE_INCOME_SOURCES' ? (
        <div className="rounded-xl border border-[#f3c7c2] bg-red-soft p-3.5 flex flex-col gap-2 text-[13px] text-red" role="alert">
          <div className="flex items-start gap-2 font-semibold">
            <TriangleAlert className="size-4 shrink-0 mt-0.5" />
            <span>{eligibility.error}</span>
          </div>
          {eligibility.recommendedFilingTypes.length && onSelectFilingType ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[12px] font-semibold text-text-2">Switch filing category:</span>
              {eligibility.recommendedFilingTypes.map((ft) => (
                <button
                  key={ft}
                  type="button"
                  onClick={() => onSelectFilingType(ft)}
                  className="px-2.5 py-1 rounded-lg border border-line-strong bg-white text-ink text-[12px] font-semibold hover:border-ink transition">
                  {ft}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {eligibility.eligible && eligibility.requiresAdditionalChecks && eligibility.additionalChecks.length ? (
        <Note tone="gold" icon={TriangleAlert}>
          <p className="font-semibold mb-1">Additional eligibility checks required</p>
          <ul className="list-disc pl-4 flex flex-col gap-1 text-[12.5px]">
            {eligibility.additionalChecks.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </Note>
      ) : null}
    </div>
  )
}

export function ItrFilingPage({ meta, acct, apiBase = '/client', base = '/app/itr' }) {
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
    pagesLoaded.current = Math.max(1, Math.ceil(count / 20))
    userApi(apiBase + '/itr-filings?limit=' + count + '&page=1')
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
  }, [apiBase, reloadTick])

  const loadMore = async () => {
    if (!listMeta || listMeta.page >= listMeta.pages || loadingMore) return
    setLoadingMore(true)
    const nextPage = pagesLoaded.current + 1
    try {
      const r = await userApi(apiBase + '/itr-filings?limit=20&page=' + nextPage)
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

  const { items: docItems, loading: docsLoading, error: docsError, reload: reloadDocs } = useDynamicChecklist('itr', meta?.documentRequirements?.itr ?? [], apiBase)

  const [f, setF] = useState(() => ({
    assessmentYear: years[0],
    filingType: filingTypes[0],
    applicantName: acct?.user?.name ?? '',
    pan: '',
    contactPhone: acct?.user?.phone ?? '',
    contactEmail: acct?.user?.email ?? acct?.email ?? '',
    incomeSources: [incomeSources[0]],
    capitalGainsType: 'unsure',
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
    setF((prev) => {
      const next = prev.incomeSources.includes(s) ? prev.incomeSources.filter((x) => x !== s) : [...prev.incomeSources, s]
      return {
        ...prev,
        incomeSources: next,
        capitalGainsType: next.includes('Capital Gains') ? prev.capitalGainsType : 'unsure',
      }
    })

  const eligibility = useMemo(
    () =>
      evaluateItrEligibility({
        assessmentYear: f.assessmentYear,
        filingType: f.filingType,
        incomeSources: f.incomeSources,
        annualIncomeRange: f.annualIncomeRange,
        capitalGainsType: f.capitalGainsType,
      }),
    [f.assessmentYear, f.filingType, f.incomeSources, f.annualIncomeRange, f.capitalGainsType],
  )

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
    eligibility.eligible &&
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
      const payload = {
        assessmentYear: f.assessmentYear,
        filingType: f.filingType,
        applicantName: f.applicantName.trim(),
        pan: f.pan,
        contactPhone: f.contactPhone,
        contactEmail: f.contactEmail.trim(),
        incomeSources: f.incomeSources,
        capitalGainsType: f.incomeSources.includes('Capital Gains') ? f.capitalGainsType : 'unsure',
        annualIncomeRange: f.annualIncomeRange,
        taxRegime: f.taxRegime,
        note: f.note.trim(),
      }
      if (!draftIdRef.current) {
        app = (await userApi(apiBase + '/itr-filings', { method: 'POST', body: payload })).data
        draftIdRef.current = app.id
      } else {
        app = (await userApi(apiBase + '/itr-filings/' + draftIdRef.current, { method: 'PATCH', body: payload })).data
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
          await userApi(apiBase + '/itr-filings/' + appId + '/documents', { method: 'POST', body: fd })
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
          await userApi(apiBase + '/itr-filings/' + appId + '/submit', { method: 'POST' })
        } catch (subErr) {
          if (subErr?.code !== 'ALREADY_SUBMITTED') throw subErr
        }
      }
      draftIdRef.current = ''
      uploadedFilesRef.current.clear()
      nav(base + '/' + appId)
    } catch (err) {
      toast(errText(err), 'red')
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5 max-w-5xl">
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
            <Link key={g.id} to={base + '/' + g.id} className="card p-4 flex flex-wrap items-center gap-2.5 sm:gap-3 hover:border-line-strong">
              <span className="flex-1 min-w-[180px]">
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

        <IncomeSourcesPicker
          incomeSources={incomeSources}
          selected={f.incomeSources}
          onToggle={toggleSource}
          eligibility={eligibility}
          assessmentYear={f.assessmentYear}
          capitalGainsType={f.capitalGainsType}
          onCapitalGainsChange={(capitalGainsType) => setF((prev) => ({ ...prev, capitalGainsType }))}
          onSelectFilingType={(filingType) => setF((prev) => ({ ...prev, filingType }))}
        />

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
        ) : !eligibility.eligible ? (
          <p className="text-[12.5px] text-red font-medium">{eligibility.error}</p>
        ) : missingReq.length > 0 && !docsLoading ? (
          <p className="text-[12.5px] text-muted">Attach required documents ({missingReq.map((d) => d.name).join(', ')}) to submit.</p>
        ) : null}

        {(() => {
          const base = meta.itrPricing?.fees?.[f.filingType]
          const pf = meta.itrPricing?.platformFee ?? 0
          const gstPct = Math.round((meta.rates?.gst ?? 0.18) * 10000) / 100
          if (base == null && pf <= 0) return null
          const estGst = base != null ? Math.round((base + pf) * (meta.rates?.gst ?? 0.18) * 100) / 100 : null
          const estTotal = base != null ? Math.round((base + pf + estGst) * 100) / 100 : null
          return (
            <div className="rounded-xl border border-line bg-surface-2/60 p-3.5 flex flex-col gap-1.5">
              <p className="text-[12px] font-bold text-text-2">Pricing for {f.filingType}</p>
              {base != null ? <BillRow label="ITR service charge" value={inr(base)} /> : <BillRow label="ITR service charge" value="Quoted after review" />}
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

        <Button type="submit" size="lg" loading={busy} disabled={!formValid}>
          {draftIdRef.current ? 'Retry upload & submit' : 'Submit ITR application'}
        </Button>
      </form>
    </div>
  )
}

export function ItrFilingDetailPage({ meta, apiBase = '/client', base = '/app/itr', helpBase = '/app/help' }) {
  const { id } = useParams()
  const toast = useToast()
  const { data: g, error, reload } = useItrDetailApi(id, apiBase)
  const { pay, dialog } = useGatewayPay()
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [paying, setPaying] = useState(false)
  const [previewDoc, setPreviewDoc] = useState(null)
  const [editingDraft, setEditingDraft] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)
  const [draftEdit, setDraftEdit] = useState(null)
  const [typed, setTyped] = useState('')
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState('')
  const [preview, setPreview] = useState(null)
  const [previewBusy, setPreviewBusy] = useState(false)

  useLive('user', { 'itr:update': (p) => p.number === id && reload(), reconnect: reload })

  const canPreviewFee = !!(g && g.fee && g.fee.total > 0 && !g.paid && g.status !== 'closed' && g.status !== 'draft' && ((g.missingRequiredDocs?.length ?? 0) === 0 || !!g.docOverride))
  const feeTotalKey = g?.fee?.total ?? null
  useEffect(() => {
    if (!canPreviewFee) {
      setPreview(null)
      return
    }
    let live = true
    setPreviewBusy(true)
    userApi(apiBase + '/itr-filings/' + id + '/checkout' + (code ? '?code=' + encodeURIComponent(code) : ''))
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
  }, [apiBase, id, canPreviewFee, feeTotalKey, code])

  const cfg = meta?.itrConfig ?? {}
  const years = useMemo(() => (cfg.assessmentYears?.length ? cfg.assessmentYears : ['2026-27', '2025-26', '2024-25']), [cfg.assessmentYears])
  const filingTypes = useMemo(() => (cfg.filingTypes?.length ? cfg.filingTypes : ['Salaried / Pension (ITR-1)', 'Capital Gains / Multiple Properties (ITR-2)', 'Business / Profession (ITR-3)', 'Presumptive Business / Freelancer (ITR-4)', 'Other / Not sure']), [cfg.filingTypes])
  const incomeSources = useMemo(() => (cfg.incomeSources?.length ? cfg.incomeSources : ['Salary', 'Business / Profession', 'House Property', 'Capital Gains', 'Freelance / Consultancy', 'Other Income']), [cfg.incomeSources])
  const incomeRanges = useMemo(() => (cfg.incomeRanges?.length ? cfg.incomeRanges : ['Below ₹2.5 Lakh', '₹2.5 Lakh – ₹5 Lakh', '₹5 Lakh – ₹10 Lakh', '₹10 Lakh – ₹25 Lakh', 'Above ₹25 Lakh']), [cfg.incomeRanges])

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
      await userApi(apiBase + '/itr-filings/' + id + '/documents', { method: 'POST', body: fd })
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
      await userApi(apiBase + '/itr-filings/' + id + '/documents/' + docId, { method: 'DELETE' })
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
      await userApi(apiBase + '/itr-filings/' + id + '/submit', { method: 'POST' })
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
      const co = (await userApi(apiBase + '/itr-filings/' + id + '/checkout', { method: 'POST', body: code ? { code } : {} })).data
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
  const detailEligibility =
    g.eligibility ??
    evaluateItrEligibility({
      assessmentYear: g.assessmentYear,
      filingType: g.filingType,
      incomeSources: g.incomeSources ?? [],
      annualIncomeRange: g.annualIncomeRange,
      capitalGainsType: g.capitalGainsType,
    })

  const openDraftEditor = () => {
    setDraftEdit({
      assessmentYear: g.assessmentYear,
      filingType: g.filingType,
      incomeSources: [...(g.incomeSources ?? [])],
      capitalGainsType: g.capitalGainsType ?? 'unsure',
      annualIncomeRange: g.annualIncomeRange,
      taxRegime: g.taxRegime ?? 'unsure',
      note: g.note ?? '',
    })
    setEditingDraft(true)
  }

  const draftEditEligibility = draftEdit
    ? evaluateItrEligibility({
        assessmentYear: draftEdit.assessmentYear,
        filingType: draftEdit.filingType,
        incomeSources: draftEdit.incomeSources,
        annualIncomeRange: draftEdit.annualIncomeRange,
        capitalGainsType: draftEdit.capitalGainsType,
      })
    : null

  const saveDraftEdit = async () => {
    if (!draftEdit || !draftEditEligibility?.eligible) return
    setSavingDraft(true)
    try {
      await userApi(apiBase + '/itr-filings/' + id, {
        method: 'PATCH',
        body: {
          ...draftEdit,
          capitalGainsType: draftEdit.incomeSources.includes('Capital Gains') ? draftEdit.capitalGainsType : 'unsure',
        },
      })
      toast('Draft details updated', 'green')
      setEditingDraft(false)
      reload()
    } catch (err) {
      toast(errText(err), 'red')
    } finally {
      setSavingDraft(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 max-w-5xl">
      <PageHead back={base} title={g.id + ' · AY ' + g.assessmentYear} sub={g.pan + ' · ' + g.filingType} right={<Pill tone={st[1]}>{st[0]}</Pill>} />

      {isDraft ? (
        <Card className="p-4 flex flex-col gap-3 border-orange/40 bg-orange/5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold text-[14px]">Draft application — not submitted yet</p>
            {!editingDraft ? (
              <Button size="sm" variant="line" icon={Pencil} onClick={openDraftEditor}>
                Edit details
              </Button>
            ) : null}
          </div>
          {!detailEligibility.eligible ? (
            <div className="rounded-xl border border-[#f3c7c2] bg-red-soft p-3 text-[13px] text-red font-medium">
              {detailEligibility.error}
            </div>
          ) : null}
          {editingDraft && draftEdit ? (
            <div className="flex flex-col gap-3 pt-1">
              <div className="grid sm:grid-cols-2 gap-3">
                <Select
                  label="Assessment year (AY)"
                  value={draftEdit.assessmentYear}
                  onChange={(e) => setDraftEdit((prev) => ({ ...prev, assessmentYear: e.target.value }))}
                  options={years.map((y) => ({ value: y, label: 'AY ' + y }))}
                />
                <Select
                  label="Filing category"
                  value={draftEdit.filingType}
                  onChange={(e) => setDraftEdit((prev) => ({ ...prev, filingType: e.target.value }))}
                  options={filingTypes}
                />
              </div>
              <IncomeSourcesPicker
                incomeSources={incomeSources}
                selected={draftEdit.incomeSources}
                onToggle={(s) =>
                  setDraftEdit((prev) => {
                    const next = prev.incomeSources.includes(s) ? prev.incomeSources.filter((x) => x !== s) : [...prev.incomeSources, s]
                    return { ...prev, incomeSources: next, capitalGainsType: next.includes('Capital Gains') ? prev.capitalGainsType : 'unsure' }
                  })
                }
                eligibility={draftEditEligibility}
                assessmentYear={draftEdit.assessmentYear}
                capitalGainsType={draftEdit.capitalGainsType}
                onCapitalGainsChange={(capitalGainsType) => setDraftEdit((prev) => ({ ...prev, capitalGainsType }))}
                onSelectFilingType={(filingType) => setDraftEdit((prev) => ({ ...prev, filingType }))}
              />
              <div className="grid sm:grid-cols-2 gap-3">
                <Select label="Approximate annual income" value={draftEdit.annualIncomeRange} onChange={(e) => setDraftEdit((prev) => ({ ...prev, annualIncomeRange: e.target.value }))} options={incomeRanges} />
                <Select label="Preferred tax regime" value={draftEdit.taxRegime} onChange={(e) => setDraftEdit((prev) => ({ ...prev, taxRegime: e.target.value }))} options={REGIME_OPTIONS} />
              </div>
              <Field label="Notes (optional)" as="textarea" value={draftEdit.note} onChange={(e) => setDraftEdit((prev) => ({ ...prev, note: e.target.value }))} maxLength={1000} />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" loading={savingDraft} disabled={!draftEditEligibility?.eligible} onClick={saveDraftEdit}>
                  Save changes
                </Button>
                <Button size="sm" variant="line" disabled={savingDraft} onClick={() => setEditingDraft(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-[13px] text-text-2">
                {missingCount > 0
                  ? 'Upload remaining required documents (' + g.missingRequiredDocs.map((m) => m.name).join(', ') + ') below to submit.'
                  : 'All required documents are uploaded. Submit now so our team can review your ITR.'}
              </p>
              <Button size="md" loading={submitting} disabled={missingCount > 0 || !detailEligibility.eligible} onClick={submitDraft} className="self-start">
                Submit application
              </Button>
            </>
          )}
        </Card>
      ) : null}

      {g.status === 'documents_needed' ? <Note tone="orange">Our team needs more documents. Upload or replace them below, or check the chat.</Note> : null}

      {g.fee && g.fee.total > 0 && !g.paid && !closed && !isDraft ? (
        (() => {
          const activeBill = preview?.bill ?? g.fee
          const activeOffer = preview?.offer ?? null
          return (
            <Card className="p-5 flex flex-col gap-2.5 border-ink border-[1.5px]">
              <p className="font-bold">Service fee</p>
              <BillRow label="ITR filing fee" value={inr(activeBill.fee)} />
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
                    offersPath={apiBase === '/advocate' ? '/advocate/offers' : '/app/offers'}
                  />
                </div>
              ) : null}
              <Button size="lg" loading={paying} disabled={docsBlocked} onClick={payFee}>
                {activeBill.total === 0 ? 'Complete free with coupon' : 'Pay ' + inr(activeBill.total)}
              </Button>
              {docsBlocked ? <p className="text-[12px] text-red">Upload required documents before paying.</p> : null}
              {g.docOverride && missingCount > 0 ? <p className="text-[12px] text-muted">Document requirement overridden by team ({g.docOverride.reason}).</p> : null}
            </Card>
          )
        })()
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
                  ? inr(g.fee.total) +
                    (g.paid ? ' · paid ' + when(g.paidAt) : g.refunded ? ' · refunded' : ' · to pay') +
                    ((g.fee.discount ?? 0) > 0 ? ' (' + inr(g.fee.discount) + ' off' + (g.offer?.code ? ' · ' + g.offer.code : '') + ')' : '')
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
        {(g.incomeSources ?? []).includes('Capital Gains') && g.capitalGainsType ? (
          <BillRow label="Capital gains type" value={CAPITAL_GAINS_LABEL[g.capitalGainsType] ?? g.capitalGainsType} />
        ) : null}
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
        docBasePath={apiBase + '/itr-filings/' + id + '/documents'}
        emptyText="Upload your PAN card, Form 16, bank passbook or supporting income documents."
        uploading={uploading}
        onUpload={uploadDoc}
        onDelete={canDeleteDocs ? deleteDoc : null}
        previewDoc={previewDoc}
        setPreviewDoc={setPreviewDoc}
        maxDocs={maxDocs}
      />

      {g.ticket ? (
        <Link to={helpBase + '/' + g.ticket} className="card p-4 flex items-center gap-3 hover:border-line-strong">
          <MessageCircle className="size-5 text-gold-text shrink-0" />
          <span className="flex-1 min-w-0 font-semibold text-[14px]">Chat with our ITR team</span>
          <span className="text-[12px] text-muted shrink-0">{g.ticket}</span>
        </Link>
      ) : null}

      {dialog}
    </div>
  )
}

function useItrDetailApi(id, apiBase = '/client') {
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
    userApi(apiBase + '/itr-filings/' + id)
      .then((r) => alive && (setData(r.data), setError('')))
      .catch((e) => alive && setError(errText(e)))
    return () => {
      alive = false
    }
  }, [apiBase, id, tick])
  return { data, error, reload: () => setTick((t) => t + 1) }
}
