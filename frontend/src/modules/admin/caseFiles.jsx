import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Calendar, Search } from 'lucide-react'
import { ADMIN_REQ_STATUS, Button, Card, Chip, PageLoader, Pill, Select, Table } from '@/components/ui'
import { useLive } from '@/lib/live'
import { categoryOf } from '@/lib/catalog'
import { ago, dateShort } from '@/lib/format'
import { PageHead } from '../portal/common'
import { useAdminData } from './context'

const TABS = [
  { key: 'ongoing', label: 'Ongoing' },
  { key: 'upcoming', label: 'Upcoming hearings' },
  { key: 'disputed', label: 'Disputed' },
  { key: 'completed', label: 'Completed' },
  { key: 'all', label: 'All cases' },
]

export function CaseFiles() {
  const nav = useNavigate()
  const [tab, setTab] = useState('ongoing')
  const [category, setCategory] = useState('')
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
    '/admin/case-files?limit=25&tab=' + tab + '&page=' + page + (category ? '&category=' + encodeURIComponent(category) : '') + (q ? '&q=' + encodeURIComponent(q) : ''),
  )
  useLive('admin', { 'queue:update': reload, reconnect: reload })

  if (error) {
    return (
      <Card className="p-6 flex flex-col items-start gap-3">
        <p className="font-bold">Could not load case files</p>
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
        title="Case files"
        sub="Full case progress, court numbers, hearing history, and upcoming hearing dates across active and completed cases."
        right={
          <div className="flex flex-wrap gap-2 items-center w-full sm:w-auto">
            {cats?.length ? (
              <Select
                value={category}
                onChange={(e) => (setCategory(e.target.value), setPage(1))}
                aria-label="Filter by category"
                options={[{ value: '', label: 'All categories' }, ...cats.map((c) => ({ value: c.key, label: c.name }))]}
              />
            ) : null}
            <label className="flex items-center gap-2 h-11 px-3 rounded-xl border border-line-strong bg-white w-full sm:w-72 focus-within:border-ink">
              <Search className="size-4 text-muted" />
              <input
                value={search}
                maxLength={40}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Case ID, CNR no., court, client, advocate"
                className="flex-1 bg-transparent outline-none text-[14px]"
                aria-label="Search case files"
              />
            </label>
          </div>
        }
      />

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Chip key={t.key} active={tab === t.key} onClick={() => (setTab(t.key), setPage(1))}>
            {t.label}
          </Chip>
        ))}
      </div>

      {loading && !data ? (
        <PageLoader />
      ) : (
        <Table
          head={['Case & Court', 'Category', 'Client', 'Advocate', 'Next hearing', 'Updates', 'Status']}
          empty="No case files found"
          onRow={(_r, i) => nav('/admin/case-files/' + data[i].id)}
          rowKey={(_r, i) => data[i].id}
          rows={data.map((r) => {
            const st = ADMIN_REQ_STATUS[r.status] ?? { label: r.status, tone: 'neutral' }
            const cm = r.caseMeta ?? {}
            return {
              cells: [
                <div key="n">
                  <p className="font-bold">
                    {r.id}
                    {cm.partyName ? <span className="font-semibold text-text-2"> · {cm.partyName}</span> : null}
                  </p>
                  <p className="text-[12px] text-muted truncate max-w-[220px]">
                    {[cm.caseNumber, cm.courtName || r.district, cm.caseStatus].filter(Boolean).join(' · ')}
                  </p>
                </div>,
                catName(r.category),
                r.client,
                r.advocate ? 'Adv. ' + r.advocate : '—',
                cm.nextHearingAt ? (
                  <span key="nh" className="inline-flex items-center gap-1 font-semibold text-gold-text">
                    <Calendar className="size-3.5" />
                    {dateShort(new Date(cm.nextHearingAt).getTime())}
                  </span>
                ) : (
                  '—'
                ),
                <div key="u">
                  <p className="font-semibold">{cm.updateCount ?? 0} logged</p>
                  <p className="text-[11.5px] text-muted">{cm.lastUpdateAt ? ago(new Date(cm.lastUpdateAt).getTime()) : 'No updates'}</p>
                </div>,
                <Pill key="s" tone={st.tone}>
                  {st.label}
                </Pill>,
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
