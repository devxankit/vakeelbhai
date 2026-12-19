import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, ClipboardList, Pencil, Plus } from 'lucide-react'
import { Button, Card, Chip, Drawer, EmptyState, Field, Note, PageLoader, Pill, Select, Table, Toggle, useToast } from '@/components/ui'
import { adminApi, errText } from '@/lib/api'
import { PageHead } from '../portal/common'
import { useAdminData } from './context'

const blankDoc = { name: '', description: '', appliesTo: 'both', required: true, active: true }
const APPLIES_LABEL = { gst: 'GST', itr: 'ITR', both: 'Both (GST & ITR)' }
const APPLIES_TONE = { gst: 'blue', itr: 'gold', both: 'green' }

function LoadError({ error, onRetry }) {
  return (
    <Card className="p-6 flex flex-col items-start gap-3">
      <p className="font-bold">Could not load document requirements</p>
      <p className="text-[14px] text-muted">{error}</p>
      <Button size="sm" variant="line" onClick={onRetry}>
        Try again
      </Button>
    </Card>
  )
}

/**
 * Shared dynamic document checklist management for GST (New Registration) and ITR applications.
 */
export function DocumentRequirements() {
  const toast = useToast()
  const { data, error, loading, reload, setData } = useAdminData('/admin/documents')
  const [filter, setFilter] = useState('all')
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)
  const [busyId, setBusyId] = useState('')

  const move = async (i, dir) => {
    const ids = data.map((d) => d.id)
    const j = i + dir
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    setBusy(true)
    try {
      setData((await adminApi('/admin/documents/order', { method: 'PUT', body: { ids } })).data)
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setBusy(false)
    }
  }

  const patch = async (d, body, msg) => {
    if (busyId) return
    setBusyId(d.id)
    try {
      const res = await adminApi('/admin/documents/' + d.id, { method: 'PATCH', body })
      setData(data.map((x) => (x.id === d.id ? res.data : x)))
      toast(msg(res.data), 'green')
    } catch (e) {
      toast(errText(e), 'red')
    } finally {
      setBusyId('')
    }
  }

  if (loading && !data) return <PageLoader />
  if (error) return <LoadError error={error} onRetry={reload} />

  const visible = filter === 'all' ? data : data.filter((d) => d.appliesTo === filter)

  return (
    <div className="flex flex-col gap-5">
      <PageHead
        title="Document checklist"
        sub="Shared document requirements shown dynamically in new GST Registration and ITR Filing forms. Existing submitted applications retain their own snapshot."
        right={
          <Button icon={Plus} onClick={() => setEdit({ ...blankDoc })}>
            Add document
          </Button>
        }
      />

      <div className="flex flex-wrap gap-2 items-center">
        {[
          ['all', 'All'],
          ['both', 'Both (GST & ITR)'],
          ['gst', 'GST only'],
          ['itr', 'ITR only'],
        ].map(([k, l]) => (
          <Chip key={k} active={filter === k} onClick={() => setFilter(k)}>
            {l}
          </Chip>
        ))}
        {filter !== 'all' ? <span className="text-[12px] text-muted ml-2">Switch to All to reorder items</span> : null}
      </div>

      {visible.length === 0 ? (
        <Card>
          <EmptyState icon={ClipboardList} title="No documents in this filter" sub="Add a document requirement or switch filter." />
        </Card>
      ) : (
        <Table
          head={['Order', 'Document', 'Applies to', 'Requirement', 'Active', '']}
          rowKey={(_r, i) => visible[i].id}
          rows={visible.map((d, i) => ({
            cells: [
              <div key="o" className="flex gap-1">
                <button
                  type="button"
                  disabled={busy || filter !== 'all' || i === 0}
                  onClick={() => move(i, -1)}
                  aria-label={'Move ' + d.name + ' up'}
                  className="grid size-8 place-items-center rounded-lg border border-line disabled:opacity-30"
                >
                  <ArrowUp className="size-4" />
                </button>
                <button
                  type="button"
                  disabled={busy || filter !== 'all' || i === visible.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label={'Move ' + d.name + ' down'}
                  className="grid size-8 place-items-center rounded-lg border border-line disabled:opacity-30"
                >
                  <ArrowDown className="size-4" />
                </button>
              </div>,
              <div key="n" className="max-w-md whitespace-normal">
                <p className="font-bold">{d.name}</p>
                {d.description ? <p className="text-[12px] text-muted mt-0.5">{d.description}</p> : null}
                <p className="text-[11px] text-faint mt-0.5">{d.key}</p>
              </div>,
              <Pill key="a" tone={APPLIES_TONE[d.appliesTo] ?? 'neutral'}>
                {APPLIES_LABEL[d.appliesTo] ?? d.appliesTo}
              </Pill>,
              <button
                key="req"
                type="button"
                disabled={busyId === d.id}
                onClick={() => patch(d, { required: !d.required }, (u) => u.name + (u.required ? ' is now required' : ' is now optional'))}
                aria-label={'Toggle ' + d.name + ' required or optional'}
                title="Click to switch Required / Optional"
                className="disabled:opacity-50"
              >
                <Pill tone={d.required ? 'orange' : 'neutral'}>{busyId === d.id ? 'Saving…' : d.required ? 'Required' : 'Optional'}</Pill>
              </button>,
              <Toggle
                key="act"
                checked={d.active}
                disabled={busyId === d.id}
                onChange={() => patch(d, { active: !d.active }, (u) => u.name + (u.active ? ' activated' : ' deactivated'))}
                label={'Active ' + d.name}
              />,
              <Button key="e" size="sm" variant="line" icon={Pencil} disabled={busyId === d.id} onClick={() => setEdit({ ...d })}>
                Edit
              </Button>,
            ],
          }))}
        />
      )}

      <Note tone="neutral">
        Phone number and Email ID are always collected as contact inputs on applications, not as document uploads.
      </Note>

      <DocumentDrawer
        value={edit}
        onClose={() => setEdit(null)}
        onSaved={(saved, isNew) => {
          setData(isNew ? [...data, saved] : data.map((x) => (x.id === saved.id ? saved : x)))
          setEdit(null)
          toast(isNew ? 'Document added' : 'Document updated', 'green')
        }}
      />
    </div>
  )
}

function DocumentDrawer({ value, onClose, onSaved }) {
  const [f, setF] = useState(value)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    setF(value)
    setError('')
  }, [value])

  if (!value || !f) return null
  const isNew = !value.id
  const valid = f.name.trim().length >= 2

  const save = async (e) => {
    e.preventDefault()
    if (busy || !valid) return
    setBusy(true)
    setError('')
    try {
      const body = {
        name: f.name.trim(),
        description: f.description.trim(),
        appliesTo: f.appliesTo,
        required: !!f.required,
        active: !!f.active,
      }
      const res = isNew
        ? await adminApi('/admin/documents', { method: 'POST', body })
        : await adminApi('/admin/documents/' + value.id, { method: 'PATCH', body })
      onSaved(res.data, isNew)
    } catch (err) {
      setError(errText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer open={!!value} onClose={onClose} title={isNew ? 'Add document requirement' : 'Edit ' + value.name}>
      <form className="flex flex-col gap-4" onSubmit={save}>
        <Field label="Document name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} placeholder="e.g. Business Registration Certificate" />
        <Field
          label="Description / instructions (optional)"
          as="textarea"
          value={f.description}
          onChange={(e) => setF({ ...f, description: e.target.value })}
          maxLength={300}
          placeholder="Helpful guidance for clients uploading this document"
        />
        <Select
          label="Applies to"
          value={f.appliesTo}
          onChange={(e) => setF({ ...f, appliesTo: e.target.value })}
          options={[
            { value: 'both', label: 'Both (GST Registration & ITR Filing)' },
            { value: 'gst', label: 'GST New Registration only' },
            { value: 'itr', label: 'ITR Filing only' },
          ]}
        />
        <div className="flex items-center justify-between py-2 border-y border-line-soft">
          <div>
            <p className="text-[14px] font-semibold">Required document</p>
            <p className="text-[12px] text-muted">Clients must upload this before submitting</p>
          </div>
          <Toggle checked={f.required} onChange={(v) => setF({ ...f, required: v })} label="Required" />
        </div>
        <div className="flex items-center justify-between py-1">
          <div>
            <p className="text-[14px] font-semibold">Active</p>
            <p className="text-[12px] text-muted">Shown automatically in new applications</p>
          </div>
          <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Active" />
        </div>
        {error ? <Note tone="orange">{error}</Note> : null}
        <Button type="submit" size="lg" loading={busy} disabled={!valid}>
          {isNew ? 'Create document' : 'Save changes'}
        </Button>
      </form>
    </Drawer>
  )
}
