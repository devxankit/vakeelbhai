import { useEffect } from 'react'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const DAY = 24 * 60 * 60 * 1000
const DEFAULT_DESC = 'Vakeel Bhai connects you with Bar Council-verified advocates for criminal, civil, matrimonial, accident, consumer and notary matters. Private chat, safe payments released only when you confirm. e-Challan and GST filing too.'

const toDate = (v) => {
  if (v == null || v === '') return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

export function dateShort(ts) {
  const d = toDate(ts)
  if (!d) return '—'
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear()
}

export function time(ts) {
  const d = toDate(ts)
  if (!d) return '—'
  const h = d.getHours()
  return (h % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0') + (h < 12 ? ' am' : ' pm')
}

export function ago(ts, now = Date.now()) {
  const d = toDate(ts)
  if (!d) return '—'
  const s = Math.max(0, Math.round((now - d.getTime()) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return m + ' min ago'
  const h = Math.round(m / 60)
  if (h < 24) return h + ' h ago'
  const days = Math.round(h / 24)
  if (days < 8) return days + ' d ago'
  return dateShort(d)
}

export function phonePretty(p = '') {
  const d = String(p).replace(/\D/g, '').slice(-10)
  return d.length === 10 ? d.slice(0, 5) + ' ' + d.slice(5) : d
}

export function addMonths(ts, months) {
  const d = new Date(ts)
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(day, lastDay))
  return d.getTime()
}

/** Download rows as a CSV file (admin reports). */
export function downloadCsv(name, rows) {
  const esc = (v) => {
    const s = v == null ? '' : String(v)
    const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s
    return '"' + safe.replace(/"/g, '""') + '"'
  }
  const csv = rows.map((r) => r.map(esc).join(',')).join('\n')
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function useTitle(title, description) {
  // Small SEO helper: per-page <title> and meta description.
  useEffect(() => {
    if (typeof document === 'undefined') return
    document.title = title ? title + ' · Vakeel Bhai' : 'Vakeel Bhai: legal help from verified advocates'
    const m = document.querySelector('meta[name="description"]')
    if (m) m.setAttribute('content', description || DEFAULT_DESC)
  }, [title, description])
}
