import { useEffect, useState } from 'react'
import { CheckCircle2, RefreshCw, Trash2, Upload } from 'lucide-react'
import { Card, Modal, Pill } from '@/components/ui'
import SecureImage from '@/components/SecureImage'
import { userApi, userFileUrl } from '@/lib/api'

const MAX_MB = 5
const VALID_IMG = /^image\/(jpeg|png|webp)$/

/** Split slash-separated document names (e.g. "Rent Agreement / NOC") into situation choices. */
export function docVariants(item) {
  if (!item?.name?.includes('/')) return []
  const parts = item.name.split('/').map((s) => s.trim()).filter(Boolean)
  return parts.length >= 2 ? parts : []
}

/** Fetches live active document requirements for 'gst' or 'itr' without caching. */
export function useDynamicChecklist(service, initial = [], apiBase = '/client') {
  const [items, setItems] = useState(initial)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    setLoading(true)
    userApi(apiBase + '/document-requirements?service=' + service)
      .then((r) => alive && (setItems(Array.isArray(r.data) ? r.data : []), setError('')))
      .catch((e) => alive && setError(e?.message || 'Could not load document checklist'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [apiBase, service, tick])
  return { items, loading, error, reload: () => setTick((t) => t + 1) }
}

/** Inline document checklist stager used on New GST Registration and New ITR forms. */
export function ChecklistStager({ items, loading, error, onRetry, staged, onStage, extraFiles, onExtraAdd, onExtraRemove, onInvalid, maxDocs = 15 }) {
  const stagedChecklistCount = items.filter((d) => staged[d.key]?.file).length
  const totalCount = stagedChecklistCount + extraFiles.length

  const handleFile = (item, e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!VALID_IMG.test(file.type) || file.size > MAX_MB * 1024 * 1024) {
      return onInvalid('Choose a JPG, PNG or WebP photo up to ' + MAX_MB + ' MB')
    }
    const alreadyAttached = !!staged[item.key]?.file
    if (!alreadyAttached && totalCount >= maxDocs) {
      return onInvalid('You can attach at most ' + maxDocs + ' documents per application')
    }
    const variants = docVariants(item)
    const chosenLabel = staged[item.key]?.label || variants[0] || item.name
    onStage(item.key, { file, label: chosenLabel })
  }

  const handleExtra = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!VALID_IMG.test(file.type) || file.size > MAX_MB * 1024 * 1024) {
      return onInvalid('Choose a JPG, PNG or WebP photo up to ' + MAX_MB + ' MB')
    }
    if (totalCount >= maxDocs) {
      return onInvalid('You can attach at most ' + maxDocs + ' documents per application')
    }
    onExtraAdd(file)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-bold text-[15px]">Document checklist</p>
        <span className="text-[12px] text-muted">
          {loading ? 'Loading checklist…' : totalCount + ' / ' + maxDocs + ' attached'}
        </span>
      </div>
      {error ? (
        <div className="rounded-xl border border-orange/40 bg-orange/5 p-3 flex items-center justify-between gap-3">
          <p className="text-[12.5px] text-text-2">{error}</p>
          {onRetry ? (
            <button type="button" onClick={onRetry} className="text-[12.5px] font-semibold underline shrink-0">
              Retry
            </button>
          ) : null}
        </div>
      ) : null}
      {items.length ? (
        <div className="flex flex-col gap-2.5">
          {items.map((item) => {
            const variants = docVariants(item)
            const entry = staged[item.key]
            const activeLabel = entry?.label || variants[0] || item.name
            return (
              <div key={item.key} className="rounded-xl border border-line p-3.5 flex flex-col gap-2 bg-white">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-[14px]">{item.name}</p>
                      <Pill tone={item.required ? 'orange' : 'neutral'}>{item.required ? 'Required' : 'Optional'}</Pill>
                    </div>
                    {item.description ? <p className="text-[12px] text-muted mt-0.5">{item.description}</p> : null}
                  </div>
                  {entry?.file ? (
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-green shrink-0">
                      <CheckCircle2 className="size-4" /> Attached
                    </span>
                  ) : null}
                </div>

                {variants.length ? (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[12px] text-muted mr-1">Submitting:</span>
                    {variants.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => onStage(item.key, { ...entry, label: v })}
                        className={'px-2.5 py-1 rounded-lg text-[12px] font-semibold border ' + (activeLabel === v ? 'bg-ink text-white border-ink' : 'bg-white text-text border-line hover:border-line-strong')}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                ) : null}

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[12px] text-muted truncate">{entry?.file ? entry.file.name : 'JPG, PNG or WebP (max 5 MB)'}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {entry?.file ? (
                      <button
                        type="button"
                        onClick={() => onStage(item.key, null)}
                        aria-label={'Remove ' + item.name}
                        className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 h-8 text-[12px] text-muted hover:text-red"
                      >
                        <Trash2 className="size-3.5" /> Remove
                      </button>
                    ) : null}
                    <label className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong px-3 h-9 text-[12.5px] font-semibold cursor-pointer hover:border-ink">
                      <Upload className="size-3.5" /> {entry?.file ? 'Replace' : 'Attach photo'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => handleFile(item, e)} />
                    </label>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      ) : !loading && !error ? (
        <p className="text-[12.5px] text-muted">No mandatory checklist items configured right now. You can still attach supporting documents below.</p>
      ) : null}

      <div className="rounded-xl border border-dashed border-line-strong p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[13px] font-semibold">Additional supporting documents (optional)</p>
            <p className="text-[12px] text-muted">Any extra papers (up to {maxDocs} total files)</p>
          </div>
          <label className={'inline-flex items-center gap-1.5 rounded-xl border border-line-strong px-3 h-9 text-[12.5px] font-semibold shrink-0 ' + (totalCount >= maxDocs ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer hover:border-ink')}>
            <Upload className="size-3.5" /> Add photo
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={handleExtra} disabled={totalCount >= maxDocs} />
          </label>
        </div>
        {extraFiles.length ? (
          <div className="flex flex-wrap gap-2">
            {extraFiles.map((f, i) => (
              <span key={i} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface text-[12px]">
                {f.name}
                <button type="button" onClick={() => onExtraRemove(i)} className="text-muted hover:text-red" aria-label="Remove extra file">
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function DocThumbTile({ doc, path, label, open, uploading, onPreview, onReplace, onDelete }) {
  return (
    <div className="flex flex-col gap-1 items-center">
      <button type="button" onClick={() => onPreview(doc)} className="rounded-lg overflow-hidden border border-line hover:border-ink">
        <SecureImage load={userFileUrl} path={path} alt={doc.name || label} className="size-20 object-cover" />
      </button>
      {open ? (
        <div className="flex items-center gap-1">
          <label
            title="Replace document"
            aria-label={'Replace ' + (doc.name || label)}
            className={'inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-[11px] font-medium ' + (uploading ? 'opacity-40 pointer-events-none' : 'cursor-pointer hover:border-ink')}
          >
            <RefreshCw className="size-3" /> Replace
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={onReplace} disabled={uploading} />
          </label>
          {onDelete ? (
            <button
              type="button"
              title="Delete document"
              aria-label={'Delete ' + (doc.name || label)}
              disabled={uploading}
              onClick={() => onDelete(doc.id)}
              className="inline-flex items-center rounded border border-line px-1.5 py-0.5 text-[11px] text-muted hover:text-red disabled:opacity-40"
            >
              <Trash2 className="size-3" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** Detail-page document section supporting frozen checklist snapshots, replace, delete, and legacy/return docs. */
export function ChecklistDetailCard({ g, docBasePath, emptyText, uploading, onUpload, onDelete, previewDoc, setPreviewDoc, maxDocs = 15 }) {
  const open = !['filed', 'closed'].includes(g.status)
  const checklist = g.docChecklist ?? []
  const checklistKeys = new Set(checklist.map((c) => c.key))
  const extraDocs = (g.docs ?? []).filter((d) => !d.requirementKey || !checklistKeys.has(d.requirementKey))
  const [variantChoice, setVariantChoice] = useState({})
  const atLimit = (g.docs?.length ?? 0) >= maxDocs

  const pickFile = (item, e, replaceDocId = '') => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const variants = item ? docVariants(item) : []
    const chosen = item ? variantChoice[item.key] || variants[0] || item.name : file.name
    onUpload(file, chosen, item?.key || '', replaceDocId)
  }

  return (
    <Card className="p-5 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-bold">Documents ({g.docs.length} / {maxDocs})</p>
        {open ? (
          <label className={'inline-flex items-center gap-2 rounded-xl border border-line-strong px-3 h-10 text-[13px] font-semibold ' + (atLimit || uploading ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer')}>
            <Upload className="size-4" /> Add photo
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => pickFile(null, e)} disabled={uploading || atLimit} />
          </label>
        ) : null}
      </div>

      {checklist.length ? (
        <div className="flex flex-col gap-2.5">
          {checklist.map((item) => {
            const files = g.docs.filter((d) => d.requirementKey === item.key)
            const variants = docVariants(item)
            const chosen = variantChoice[item.key] || variants[0] || item.name
            return (
              <div key={item.key} className="rounded-xl border border-line p-3 flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-[14px]">{item.name}</p>
                      <Pill tone={item.required ? 'orange' : 'neutral'}>{item.required ? 'Required' : 'Optional'}</Pill>
                      <Pill tone={files.length ? 'green' : 'neutral'}>{files.length ? files.length + ' uploaded' : 'Not uploaded'}</Pill>
                    </div>
                    {item.description ? <p className="text-[12px] text-muted mt-0.5">{item.description}</p> : null}
                  </div>
                  {open ? (
                    <label className={'inline-flex items-center gap-1.5 rounded-xl border border-line-strong px-3 h-9 text-[12.5px] font-semibold shrink-0 ' + (atLimit || uploading ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer hover:border-ink')}>
                      <Upload className="size-3.5" /> {files.length ? 'Add more' : 'Upload'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => pickFile(item, e)} disabled={uploading || atLimit} />
                    </label>
                  ) : null}
                </div>
                {open && variants.length ? (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[12px] text-muted mr-1">Type:</span>
                    {variants.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setVariantChoice((prev) => ({ ...prev, [item.key]: v }))}
                        className={'px-2.5 py-0.5 rounded-lg text-[12px] font-semibold border ' + (chosen === v ? 'bg-ink text-white border-ink' : 'bg-white text-text border-line')}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                ) : null}
                {files.length ? (
                  <div className="flex flex-wrap gap-3">
                    {files.map((d) => (
                      <DocThumbTile
                        key={d.id}
                        doc={d}
                        path={docBasePath + '/' + d.id}
                        label={item.name}
                        open={open}
                        uploading={uploading}
                        onPreview={setPreviewDoc}
                        onReplace={(e) => pickFile(item, e, d.id)}
                        onDelete={onDelete}
                      />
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
          {checklist.length ? <p className="text-[13px] font-semibold text-muted mb-2">Other documents</p> : null}
          <div className="flex flex-wrap gap-3">
            {extraDocs.map((d) => (
              <DocThumbTile
                key={d.id}
                doc={d}
                path={docBasePath + '/' + d.id}
                label="Document"
                open={open}
                uploading={uploading}
                onPreview={setPreviewDoc}
                onReplace={(e) => pickFile(null, e, d.id)}
                onDelete={onDelete}
              />
            ))}
          </div>
        </div>
      ) : !checklist.length ? (
        <p className="text-[13px] text-muted">{emptyText}</p>
      ) : null}

      <Modal open={!!previewDoc} wide onClose={() => setPreviewDoc(null)} title={previewDoc?.name || 'Document'}>
        {previewDoc ? <SecureImage load={userFileUrl} path={docBasePath + '/' + previewDoc.id} alt={previewDoc.name || 'Document'} className="max-h-[75vh] w-auto mx-auto rounded-lg object-contain" /> : null}
      </Modal>
    </Card>
  )
}
