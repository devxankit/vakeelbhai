/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Eye, EyeOff, Loader2, Search, User, X } from 'lucide-react'
import { CAT_ICON, CAT_TINT, IMG, PHOTOS } from '@/lib/catalog'

const cx = (...a) => a.filter(Boolean).join(' ')
export { cx }

/* ---------------- buttons ---------------- */

const BTN = {
  gold: 'bg-gold text-ink hover:bg-gold-dark',
  ink: 'bg-ink text-white hover:bg-ink-2 focus-visible:outline-gold',
  line: 'bg-white text-text border border-line-strong hover:bg-page',
  ghost: 'text-gold-text hover:bg-gold-tint',
  danger: 'bg-white text-red border border-[#f3c7c2] hover:bg-red-soft',
  green: 'bg-green text-white hover:brightness-95',
}

export function Button({ variant = 'gold', size = 'md', type = 'button', icon: Icon, loading, className, children, ...rest }) {
  const sz = size === 'sm' ? 'h-9 px-3 text-[13px] rounded-[10px]' : size === 'lg' ? 'h-[52px] px-6 text-[16px] rounded-xl' : 'h-11 px-4 text-[14px] rounded-xl'
  return (
    <button
      type={type}
      {...rest}
      disabled={rest.disabled || loading}
      className={cx('inline-flex items-center justify-center gap-2 font-semibold transition disabled:opacity-100 disabled:bg-surface-2 disabled:text-faint disabled:border-transparent disabled:cursor-not-allowed', sz, BTN[variant], className)}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : Icon ? <Icon className="size-[18px]" /> : null}
      {children}
    </button>
  )
}

/* ---------------- status ---------------- */

const TONE = {
  neutral: 'bg-surface-2 text-[#4A4740]',
  gold: 'bg-gold-tint text-gold-text',
  green: 'bg-green-soft text-green',
  orange: 'bg-orange-soft text-orange',
  red: 'bg-red-soft text-red',
  blue: 'bg-blue-soft text-blue',
  ink: 'bg-ink text-gold',
}
const DOT = { neutral: 'bg-muted', gold: 'bg-gold', green: 'bg-green', orange: 'bg-orange', red: 'bg-red', blue: 'bg-blue', ink: 'bg-gold' }

export function Pill({ tone = 'neutral', dot = true, children, className }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[12px] font-semibold whitespace-nowrap', TONE[tone], className)}>
      {dot ? <span className={cx('size-1.5 rounded-full', DOT[tone])} /> : null}
      {children}
    </span>
  )
}

export const REQ_STATUS = {
  submitted: { label: 'Finding advocate', tone: 'neutral' },
  assigned: { label: 'Advocate assigned', tone: 'blue' },
  accepted: { label: 'Advocate assigned', tone: 'blue' },
  quoted: { label: 'Quote received', tone: 'gold' },
  paid: { label: 'In progress', tone: 'green' },
  done: { label: 'Confirm completion', tone: 'orange' },
  completed: { label: 'Completed', tone: 'green' },
  disputed: { label: 'Disputed', tone: 'red' },
  refunded: { label: 'Refunded', tone: 'neutral' },
}
export const CASE_STATUS = {
  assigned: { label: 'New request', tone: 'gold' },
  accepted: { label: 'Send a quote', tone: 'blue' },
  quoted: { label: 'Quote sent', tone: 'gold' },
  paid: { label: 'Paid · in progress', tone: 'green' },
  done: { label: 'Awaiting confirmation', tone: 'orange' },
  completed: { label: 'Completed', tone: 'green' },
  disputed: { label: 'Disputed', tone: 'red' },
  refunded: { label: 'Refunded', tone: 'neutral' },
}
export const ADMIN_REQ_STATUS = {
  submitted: { label: 'Unassigned', tone: 'neutral' },
  assigned: { label: 'Waiting for advocate', tone: 'blue' },
  accepted: { label: 'Accepted', tone: 'blue' },
  quoted: { label: 'Quote sent', tone: 'gold' },
  paid: { label: 'Paid · in progress', tone: 'green' },
  done: { label: 'Awaiting confirmation', tone: 'orange' },
  completed: { label: 'Completed', tone: 'green' },
  disputed: { label: 'Disputed', tone: 'red' },
  refunded: { label: 'Refunded to client', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
}
export const ADV_STATUS = {
  none: { label: 'Registering', tone: 'neutral' },
  pending: { label: 'Pending review', tone: 'orange' },
  reupload: { label: 'Retake asked', tone: 'orange' },
  approved: { label: 'Verified', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' },
}

export function CategoryTag({ cat }) {
  return (
    <span className="inline-flex h-6 items-center rounded-full px-2.5 text-[12px] font-semibold whitespace-nowrap" style={{ background: cat.tone.bg, color: cat.tone.fg }}>
      {cat.short}
    </span>
  )
}

/* ---------------- inputs ---------------- */

export function Field({ label, hint, error, prefix, as = 'input', className, children, ...rest }) {
  const Tag = as
  return (
    <label className={cx('flex flex-col gap-1.5', className)}>
      {label ? <span className="text-[13px] font-semibold text-text-2">{label}</span> : null}
      <span className={cx('flex items-stretch rounded-xl border bg-white overflow-hidden focus-within:border-ink focus-within:ring-1 focus-within:ring-ink', error ? 'border-red' : 'border-line-strong')}>
        {prefix ? <span className="flex items-center px-3 border-r border-line font-bold text-[15px]">{prefix}</span> : null}
        {children ?? (
          <Tag
            {...rest}
            className={cx('flex-1 min-w-0 bg-transparent px-3.5 outline-none text-[15px] placeholder:text-faint', as === 'textarea' ? 'py-3 min-h-[120px] resize-y' : 'h-[46px]')}
          />
        )}
      </span>
      {error ? <span className="text-[12px] text-red">{error}</span> : hint ? <span className="text-[12px] text-muted">{hint}</span> : null}
    </label>
  )
}

/** A password input with a show / hide button. Takes the same props as Field. */
export function PasswordField({ label, hint, error, className, ...rest }) {
  const [show, setShow] = useState(false)
  const id = useId()
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      {label ? <label htmlFor={id} className="text-[13px] font-semibold text-text-2">{label}</label> : null}
      <span className={cx('flex items-stretch rounded-xl border bg-white focus-within:border-ink focus-within:ring-1 focus-within:ring-ink', error ? 'border-red' : 'border-line-strong')}>
        <input id={id} {...rest} type={show ? 'text' : 'password'} className="flex-1 min-w-0 bg-transparent px-3.5 outline-none text-[15px] placeholder:text-faint h-[46px] rounded-l-xl" />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? 'Hide password' : 'Show password'}
          aria-pressed={show}
          className="grid w-11 shrink-0 place-items-center text-muted hover:text-ink rounded-r-xl focus-visible:outline-offset-[-2px]"
        >
          {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
        </button>
      </span>
      {error ? <span className="text-[12px] text-red">{error}</span> : hint ? <span className="text-[12px] text-muted">{hint}</span> : null}
    </div>
  )
}

/**
 * A styled dropdown (never the browser's own list). Same API as a <select>:
 * value, onChange(e) with e.target.value, options as strings or { value, label }, disabled.
 * Long lists get a search box. The list is drawn above the page, so modals cannot clip it.
 */
export function Dropdown({ value, onChange, options, disabled, id, className, placeholder = 'Choose', searchable, labelledBy, 'aria-label': ariaLabel, menuClassName }) {
  const items = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o))
  const current = items.find((o) => String(o.value) === String(value ?? ''))
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState(null)
  const btn = useRef(null)
  const menu = useRef(null)
  const listRef = useRef(null)
  const openedAt = useRef(0)
  const listId = useId()
  const withSearch = searchable ?? items.length > 10
  const shown = q ? items.filter((o) => String(o.label).toLowerCase().includes(q.toLowerCase())) : items
  const activeId = shown[active] ? listId + '-opt-' + active : undefined

  const close = useCallback((focus = true) => {
    setOpen(false)
    if (focus) btn.current?.focus()
  }, [])

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect()
    if (!r) return
    if (r.bottom <= 0 || r.top >= window.innerHeight) {
      close(false)
      return
    }
    const width = Math.min(Math.max(r.width, 200), window.innerWidth - 16)
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
    const want = Math.min(320, 56 + shown.length * 44)
    const below = window.innerHeight - r.bottom - 8
    const up = below < Math.min(want, 220) && r.top > below
    setPos({ left, width, ...(up ? { bottom: window.innerHeight - r.top + 6, maxHeight: Math.min(320, Math.max(120, r.top - 16)) } : { top: r.bottom + 6, maxHeight: Math.min(320, Math.max(120, below)) }) })
  }, [shown.length, close])

  const show = () => {
    if (disabled) return
    setQ('')
    setActive(Math.max(0, items.findIndex((o) => o === current)))
    openedAt.current = Date.now()
    place()
    setOpen(true)
  }
  const pick = (o) => {
    if (String(o.value) !== String(value ?? '')) onChange?.({ target: { value: o.value } })
    close()
  }

  useLayoutEffect(() => {
    if (!open) return
    const onDown = (e) => !menu.current?.contains(e.target) && !btn.current?.contains(e.target) && close(false)
    const onWheel = (e) => !menu.current?.contains(e.target) && close(false)
    const onMove = (e) => {
      if (menu.current?.contains(e.target)) return
      if (Date.now() - openedAt.current > 250) close(false)
      else place()
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('wheel', onWheel, { passive: true, capture: true })
    window.addEventListener('resize', place)
    window.addEventListener('scroll', onMove, true)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('wheel', onWheel, true)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', onMove, true)
    }
  }, [open, place, close])

  useEffect(() => {
    if (!open || !listRef.current) return
    const el = listRef.current.querySelector('[data-active="true"]')
    if (!el) return
    const ul = listRef.current
    const top = el.offsetTop
    const bottom = top + el.offsetHeight
    if (top < ul.scrollTop) ul.scrollTop = top
    else if (bottom > ul.scrollTop + ul.clientHeight) ul.scrollTop = bottom - ul.clientHeight
  }, [open, active])

  const onKey = (e) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault()
        show()
      }
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(shown.length - 1, a + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(0, a - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (shown[active]) pick(shown[active])
    } else if (e.key === 'Tab') {
      if (menu.current?.contains(e.target)) {
        e.preventDefault()
        close(true)
      } else close(false)
    }
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        id={id}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={onKey}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? activeId : undefined}
        aria-labelledby={labelledBy}
        aria-label={ariaLabel}
        className={cx('flex items-center gap-2 text-left disabled:opacity-60 disabled:cursor-not-allowed', className)}>
        <span className={cx('flex-1 min-w-0 truncate', !current && 'text-faint font-normal')}>{current ? current.label : placeholder}</span>
        <ChevronDown className={cx('size-[18px] shrink-0 text-muted transition-transform', open && 'rotate-180')} />
      </button>
      {open && pos
        ? createPortal(
            <div
              ref={menu}
              onKeyDown={onKey}
              style={{ position: 'fixed', left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight }}
              className={cx('z-[70] flex flex-col rounded-xl border border-line bg-white text-text shadow-pop overflow-hidden', menuClassName)}>
              {withSearch ? (
                <div className="flex items-center gap-2 border-b border-line px-3 h-11 shrink-0 focus-within:bg-page">
                  <Search className="size-4 text-muted" />
                  <input
                    autoFocus
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value)
                      setActive(0)
                    }}
                    placeholder="Search"
                    aria-label="Search"
                    aria-controls={listId}
                    aria-activedescendant={activeId}
                    className="flex-1 min-w-0 bg-transparent outline-none text-[14px] placeholder:text-faint"
                  />
                </div>
              ) : null}
              <ul ref={listRef} id={listId} role="listbox" aria-labelledby={labelledBy} aria-label={ariaLabel} className="flex-1 overflow-y-auto overscroll-contain thin-scroll py-1">
                {shown.length === 0 ? <li className="px-4 py-3 text-[14px] text-muted">No matches</li> : null}
                {shown.map((o, i) => {
                  const sel = o === current
                  return (
                    <li
                      id={listId + '-opt-' + i}
                      key={String(o.value)}
                      role="option"
                      aria-selected={sel}
                      data-active={i === active}
                      onMouseEnter={() => setActive(i)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pick(o)}
                      className={cx('mx-1 flex items-center gap-2 rounded-lg px-3 min-h-10 py-2 cursor-pointer text-[15px]', sel ? 'bg-gold-tint font-semibold' : '', i === active && !sel ? 'bg-page' : '')}>
                      <span className="flex-1 min-w-0">{o.label}</span>
                      {sel ? <Check className="size-4 shrink-0 text-ink" strokeWidth={2.6} /> : null}
                    </li>
                  )
                })}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

export function Select({ label, options, className, value, onChange, disabled, hint, error, ...rest }) {
  const labelId = useId()
  // Not a <label> around it: clicks inside the list would re-open it through the label.
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      {label ? (
        <span id={labelId} className="text-[13px] font-semibold text-text-2">
          {label}
        </span>
      ) : null}
      <Dropdown
        {...rest}
        value={value}
        onChange={onChange}
        options={options}
        disabled={disabled}
        labelledBy={label ? labelId : undefined}
        className={cx(
          'h-[46px] w-full rounded-xl border bg-white px-3.5 text-[15px] focus:outline-none focus-visible:border-ink focus-visible:ring-1 focus-visible:ring-ink',
          error ? 'border-red' : 'border-line-strong',
        )}
      />
      {error ? <span className="text-[12px] text-red">{error}</span> : hint ? <span className="text-[12px] text-muted">{hint}</span> : null}
    </div>
  )
}

export function Chip({ active, children, ...rest }) {
  return (
    <button type="button" {...rest} aria-pressed={!!active} className={cx('h-9 px-3.5 rounded-full text-[13px] font-semibold border transition', active ? 'bg-ink text-white border-ink focus-visible:outline-gold' : 'bg-white text-text border-line-strong hover:border-ink')}>
      {children}
    </button>
  )
}

export function Toggle({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      disabled={disabled}
      aria-disabled={disabled || undefined}
      aria-checked={checked}
      aria-label={label}
      onClick={() => !disabled && onChange(!checked)}
      className={cx('relative h-7 w-12 rounded-full transition shrink-0', checked ? 'bg-ink focus-visible:outline-gold' : 'bg-line-strong', disabled && 'opacity-60 cursor-not-allowed')}>
      <span className={cx('absolute top-[3px] size-[22px] rounded-full bg-white transition-all', checked ? 'left-[23px]' : 'left-[3px]')} />
    </button>
  )
}

export function CheckBox({ checked }) {
  return <span className={cx('grid size-[22px] place-items-center rounded-md shrink-0', checked ? 'bg-gold' : 'border-[1.5px] border-[#B8B0A0] bg-white')}>{checked ? <Check className="size-3.5 text-ink" strokeWidth={3} /> : null}</span>
}

export function Radio({ checked }) {
  return (
    <span className={cx('grid size-6 place-items-center rounded-full border-2 bg-white shrink-0', checked ? 'border-ink' : 'border-[#B8B0A0]')}>
      {checked ? <span className="size-3 rounded-full bg-gold" /> : null}
    </span>
  )
}

/* ---------------- layout bits ---------------- */

export function Card({ className, children, ...rest }) {
  return (
    <div {...rest} className={cx('card', className)}>
      {children}
    </div>
  )
}

export function SectionTitle({ title, action, onAction, className }) {
  return (
    <div className={cx('flex items-center justify-between gap-3', className)}>
      <h2 className="text-[17px] font-bold">{title}</h2>
      {action ? (
        <button type="button" onClick={onAction} className="text-[13px] font-semibold text-gold-text hover:underline">
          {action}
        </button>
      ) : null}
    </div>
  )
}

export function BillRow({ label, value, strong, tone }) {
  return (
    <div className={cx('flex justify-between items-start gap-3', strong ? 'text-[16px] font-extrabold text-ink' : 'text-[14px] font-medium text-text-2', tone === 'green' && 'text-green')}>
      <span className="shrink-0">{label}</span>
      <span className="font-semibold tabular-nums text-right min-w-0 break-words">{value}</span>
    </div>
  )
}

export function Note({ tone = 'green', icon: Icon, children, className }) {
  const t = { green: 'bg-green-soft text-green-text', gold: 'bg-gold-tint text-gold-text', orange: 'bg-[#FDF3EA] text-[#7A3304]', neutral: 'bg-surface-2 text-text-2' }[tone]
  return (
    <div className={cx('flex gap-2.5 rounded-xl p-3 text-[13px] leading-relaxed font-medium', t, className)}>
      {Icon ? <Icon className="size-[18px] shrink-0 mt-px" /> : null}
      <div>{children}</div>
    </div>
  )
}

export function EmptyState({ icon: Icon, title, sub, action, onAction }) {
  return (
    <div className="flex flex-col items-center text-center gap-2.5 py-12 px-6">
      {Icon ? (
        <span className="grid size-16 place-items-center rounded-2xl bg-ink mb-1">
          <Icon className="size-7 text-gold" />
        </span>
      ) : null}
      <p className="text-[17px] font-bold">{title}</p>
      {sub ? <p className="text-[14px] text-muted max-w-md">{sub}</p> : null}
      {action ? (
        <Button size="sm" onClick={onAction} className="mt-2">
          {action}
        </Button>
      ) : null}
    </div>
  )
}

export function Timeline({ steps }) {
  return (
    <ol>
      {steps.map((s, i) => {
        const last = i === steps.length - 1
        return (
          <li key={s.title} className="flex gap-3">
            <div className="flex w-6 flex-col items-center">
              <span
                className={cx(
                  'grid size-6 place-items-center rounded-full shrink-0',
                  s.state === 'done' && 'bg-green',
                  s.state === 'now' && 'bg-gold ring-4 ring-gold-tint',
                  s.state === 'todo' && 'bg-white border-2 border-line-strong',
                )}>
                {s.state === 'done' ? <Check className="size-3.5 text-white" strokeWidth={3} /> : null}
              </span>
              {!last ? <span className={cx('w-0.5 flex-1 min-h-4', s.state === 'done' ? 'bg-green' : 'bg-line')} /> : null}
            </div>
            <div className={cx('flex-1', !last && 'pb-3.5')}>
              <p className={cx('text-[14px] font-bold', s.state === 'todo' && 'text-muted')}>{s.title}</p>
              {s.sub ? <p className={cx('text-[12px] font-medium mt-0.5', s.state === 'now' ? 'text-orange' : 'text-muted')}>{s.sub}</p> : null}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

export function Avatar({ photo, size = 40, ring, className }) {
  const src = !photo ? null : photo.startsWith?.('data:') || photo.startsWith?.('/') || photo.startsWith?.('http') || photo.startsWith?.('blob:') ? photo : PHOTOS[photo]
  return src ? (
    <img src={src} alt="" className={cx('rounded-full object-cover shrink-0 bg-surface-2', ring && 'ring-2 ring-gold', className)} style={{ width: size, height: size }} />
  ) : (
    <span className={cx('grid place-items-center rounded-full bg-surface-2 shrink-0', ring && 'ring-2 ring-gold', className)} style={{ width: size, height: size }}>
      <User className="text-[#4A4740]" style={{ width: size * 0.47, height: size * 0.47 }} />
    </span>
  )
}

/** Stand-in for a sample document image (seeded advocates). */
export function DocImage({ src, title, className }) {
  if (src && src !== 'sample') return <img src={src} alt={title} className={cx('object-contain bg-ink', className)} />
  return (
    <div className={cx('bg-[#F4EEDD] border-2 border-[#7A5A0E] p-[6%] flex flex-col gap-[5%] overflow-hidden', className)}>
      <span className="text-[10px] font-bold text-red tracking-wide">SAMPLE DOCUMENT</span>
      <span className="text-[12px] font-bold text-text leading-tight">{title}</span>
      {[90, 75, 82, 60].map((w) => (
        <span key={w} className="h-1.5 rounded bg-[#D8CDB0]" style={{ width: w + '%' }} />
      ))}
    </div>
  )
}

export function Wordmark({ dark = true, className = 'h-7' }) {
  return <img src={dark ? IMG.wordmarkWhite : IMG.wordmarkInk} alt="Vakeel Bhai" className={cx('w-auto', className)} />
}

/* ---------------- overlays ---------------- */

const dialogStack = []

function useDialogA11y(open, onClose, boxRef) {
  const id = useId()
  // Read onClose through a ref: callers pass inline functions, and re-running this effect on
  // every render would pull focus out of the field being typed in.
  const closeRef = useRef(onClose)
  useLayoutEffect(() => {
    closeRef.current = onClose
  })
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement
    dialogStack.push(id)
    if (!boxRef.current?.contains(document.activeElement)) boxRef.current?.focus({ preventScroll: true })
    const k = (e) => {
      if (dialogStack[dialogStack.length - 1] !== id) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current?.()
      } else if (e.key === 'Tab' && boxRef.current) {
        const focusables = [...boxRef.current.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])')]
        if (!focusables.length) {
          e.preventDefault()
          boxRef.current.focus()
          return
        }
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (e.shiftKey && (document.activeElement === first || document.activeElement === boxRef.current)) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', k)
    return () => {
      const idx = dialogStack.lastIndexOf(id)
      if (idx >= 0) dialogStack.splice(idx, 1)
      window.removeEventListener('keydown', k)
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) prev.focus()
    }
  }, [open, id, boxRef])
}

export function Modal({ open, onClose, title, children, footer, wide }) {
  const box = useRef(null)
  useDialogA11y(open, onClose, box)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/50 p-0 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={cx('w-full bg-white rounded-t-2xl sm:rounded-2xl shadow-pop max-h-[92vh] flex flex-col outline-none', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-line">
          <h3 className="text-[17px] font-bold">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-lg hover:bg-page">
            <X className="size-5" />
          </button>
        </div>
        <div className="overflow-y-auto thin-scroll px-5 py-4 flex flex-col gap-4">{children}</div>
        {footer ? <div className="border-t border-line px-5 py-3 flex flex-wrap justify-end gap-2">{footer}</div> : null}
      </div>
    </div>
  )
}

export function Drawer({ open, onClose, title, children, footer }) {
  const box = useRef(null)
  useDialogA11y(open, onClose, box)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink/40" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <aside ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="h-full w-full max-w-[480px] bg-white shadow-pop flex flex-col outline-none">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-line">
          <h3 className="text-[17px] font-bold">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-lg hover:bg-page">
            <X className="size-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto thin-scroll p-5 flex flex-col gap-4">{children}</div>
        {footer ? <div className="border-t border-line p-4 flex gap-2">{footer}</div> : null}
      </aside>
    </div>
  )
}

const ToastCtx = createContext(() => {})
const ConfirmCtx = createContext(async () => false)
export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  // In-page yes/no dialog (never window.confirm): const ok = await confirm({ title, body, ok, danger })
  const [ask, setAsk] = useState(null)
  const confirm = useCallback(
    (req) =>
      new Promise((resolve) =>
        setAsk((prev) => {
          prev?.resolve(false)
          return { ...req, resolve }
        }),
      ),
    [],
  )
  const answer = (v) => {
    ask?.resolve(v)
    setAsk(null)
  }
  const toast = useCallback((text, tone = 'ink') => {
    const id = Math.random()
    setItems((x) => [...x, { id, text, tone }])
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 3200)
  }, [])
  return (
    <ToastCtx.Provider value={toast}>
      <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal
        open={!!ask}
        onClose={() => answer(false)}
        title={ask?.title ?? ''}
        footer={
          <>
            <Button variant="line" onClick={() => answer(false)}>
              Cancel
            </Button>
            <Button variant={ask?.danger ? 'danger' : 'gold'} onClick={() => answer(true)}>
              {ask?.ok ?? 'OK'}
            </Button>
          </>
        }>
        {ask?.body ? <p className="text-[14px] text-text-2">{ask.body}</p> : null}
      </Modal>
      <div className="fixed bottom-20 lg:bottom-4 left-1/2 -translate-x-1/2 z-[60] max-w-[calc(100vw-2rem)] flex flex-col gap-2 items-center pointer-events-none" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx('rounded-xl px-4 py-2.5 text-[14px] font-semibold shadow-pop', t.tone === 'green' ? 'bg-green text-white' : t.tone === 'red' ? 'bg-red text-white' : 'bg-ink text-white')}>
            {t.text}
          </div>
        ))}
      </div>
      </ConfirmCtx.Provider>
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)
export const useConfirm = () => useContext(ConfirmCtx)

export function PageLoader() {
  return (
    <div className="grid min-h-[60vh] place-items-center">
      <Loader2 className="size-7 animate-spin text-gold" />
    </div>
  )
}

/** Simple table with a scroll box (admin and portals). */
export function Table({ head, rows, empty = 'Nothing here yet', onRow, rowKey }) {
  return (
    <div className="card overflow-x-auto thin-scroll">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} className="px-3.5 py-2.5 text-[12px] font-semibold text-muted border-b border-line whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={head.length} className="px-4 py-10 text-center text-[14px] text-muted">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((r, i) => (
              <tr
                key={rowKey ? rowKey(r, i) : i}
                tabIndex={onRow ? 0 : undefined}
                role={onRow ? 'button' : undefined}
                onClick={onRow ? () => onRow(r, i) : undefined}
                onKeyDown={
                  onRow
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onRow(r, i)
                        }
                      }
                    : undefined
                }
                className={cx('border-b border-line-soft last:border-0', onRow && 'cursor-pointer hover:bg-gold-wash focus-visible:bg-gold-wash')}>
                {r.cells.map((c, k) => (
                  <td key={k} className="px-3.5 py-3 text-[13.5px] whitespace-nowrap align-middle">
                    {c}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}

export function Stat({ label, value, sub, onClick }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className={cx('card p-4 text-left flex flex-col gap-1', onClick && 'hover:border-line-strong')}>
      <span className="text-[12px] font-medium text-muted">{label}</span>
      <span className="text-[22px] font-extrabold tabular-nums">{value}</span>
      {sub ? <span className="text-[12px] text-muted">{sub}</span> : null}
    </Tag>
  )
}

/**
 * A service's 3D icon on a soft tinted tile (same look as the app's CategoryArt).
 * Size and corner radius come from className, e.g. "size-12 rounded-xl" or "w-full aspect-square rounded-2xl".
 * `pad` is the space around the icon as a fraction of the tile.
 */
export function CategoryArt({ k, className = '', pad = 0.1, plain = false }) {
  const key = CAT_ICON[k] ? k : 'other'
  const [a, b] = CAT_TINT[key]
  return (
    <span className={'relative block shrink-0 overflow-hidden ' + className} style={plain ? undefined : { background: `linear-gradient(160deg, ${a}, ${b})` }}>
      <img src={CAT_ICON[key]} alt="" loading="lazy" decoding="async" className="absolute object-contain" style={{ inset: pad * 100 + '%', width: 100 - pad * 200 + '%', height: 100 - pad * 200 + '%' }} />
    </span>
  )
}

/** A 3D icon on a dark panel: cream spotlight disc with a gold halo (banners), like the app's GlowArt. */
export function GlowArt({ k, className = '' }) {
  const key = CAT_ICON[k] ? k : 'other'
  return (
    <span className={(/\b(absolute|fixed)\b/.test(className) ? '' : 'relative ') + 'grid place-items-center ' + className}>
      <span className="absolute aspect-square h-[92%] rounded-full" style={{ background: 'radial-gradient(circle, rgba(221,166,43,0.35) 60%, rgba(221,166,43,0) 72%)', transform: 'scale(1.28)' }} />
      <span className="absolute aspect-square h-[92%] rounded-full" style={{ background: 'radial-gradient(circle at 50% 42%, #FFFDF7, #F3E6C4 85%)' }} />
      <img src={CAT_ICON[key]} alt="" loading="lazy" decoding="async" className="relative aspect-square h-[70%] object-contain" />
    </span>
  )
}
