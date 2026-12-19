import { Settings } from '../settings/settings.model.js'
import { DEFAULT_DOCUMENT_REQUIREMENTS, DocumentRequirement } from './documentRequirement.model.js'

let seedingPromise = null

/**
 * Ensures initial shared document requirements exist once on a fresh database without
 * overwriting later admin edits or re-creating deactivated/modified items.
 */
export async function ensureDefaultDocumentRequirements() {
  const s = await Settings.findById('global').select('docsSeeded').lean()
  if (s?.docsSeeded) return
  if (seedingPromise) return seedingPromise
  seedingPromise = (async () => {
    try {
      const again = await Settings.findById('global').select('docsSeeded').lean()
      if (again?.docsSeeded) return
      for (const d of DEFAULT_DOCUMENT_REQUIREMENTS) {
        await DocumentRequirement.updateOne({ key: d.key }, { $setOnInsert: d }, { upsert: true })
      }
      await Settings.updateOne({ _id: 'global' }, { $set: { docsSeeded: true } }, { upsert: true })
    } finally {
      seedingPromise = null
    }
  })()
  return seedingPromise
}

export const toPublicDocumentRequirement = (d) => ({
  id: String(d._id),
  key: d.key,
  name: d.name,
  description: d.description ?? '',
  appliesTo: d.appliesTo,
  required: !!d.required,
  order: d.order ?? 0,
})

export const toAdminDocumentRequirement = (d) => ({
  ...toPublicDocumentRequirement(d),
  active: !!d.active,
  updatedAt: d.updatedAt,
})

/** Active requirements for 'gst' or 'itr', ordered cleanly for forms. */
export async function getActiveDocumentsFor(service) {
  await ensureDefaultDocumentRequirements()
  const filter = service ? { active: true, appliesTo: { $in: [service, 'both'] } } : { active: true }
  const rows = await DocumentRequirement.find(filter).sort({ order: 1, createdAt: 1 }).lean()
  return rows.map(toPublicDocumentRequirement)
}

/** Immutable checklist snapshot saved on newly created applications. */
export async function snapshotChecklistFor(service) {
  await ensureDefaultDocumentRequirements()
  const rows = await DocumentRequirement.find({ active: true, appliesTo: { $in: [service, 'both'] } })
    .sort({ order: 1, createdAt: 1 })
    .lean()
  return rows.map((d) => ({
    requirementId: d._id,
    key: d.key,
    name: d.name,
    description: d.description ?? '',
    required: !!d.required,
    order: d.order ?? 0,
  }))
}
