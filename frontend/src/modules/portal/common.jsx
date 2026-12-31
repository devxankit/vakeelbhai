/* eslint-disable react-refresh/only-export-components */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, Bell, ChevronRight, LogOut, Menu, ShieldCheck, X } from 'lucide-react'
import { Avatar, Button, Field, Modal, Note, Wordmark, cx } from '@/components/ui'
import SecureImage from '@/components/SecureImage'
import { errText, userApi, userFileUrl, userSession } from '@/lib/api'
import { IMG } from '@/lib/catalog'
import { useLive } from '@/lib/live'
import { ago, phonePretty } from '@/lib/format'
import { registerFCMToken, setupForegroundNotificationHandler } from '@/services/pushNotificationService'

/* ---------------- login (mobile OTP only) ---------------- */

const publicPost = (path, body) => userApi(path, { method: 'POST', body })

/**
 * One login for the website, like the app: choose "I am a Client" or "I am an Advocate"
 * (skipped when `role` is given), then mobile number and OTP. `onDone(role)` runs after login.
 */
export function PortalLogin({ role: initialRole, mode: initialMode = 'login', onDone }) {
  const [role, setRole] = useState(initialRole ?? null)
  const [mode, setMode] = useState(initialMode === 'signup' ? 'signup' : 'login')
  const [step, setStep] = useState(initialRole ? 'phone' : 'role')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [resendIn, setResendIn] = useState(0)
  const busyRef = useRef(false)
  useEffect(() => {
    if (resendIn <= 0) return
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [resendIn])
  const ok = /^[6-9]\d{9}$/.test(phone)
  const isClient = role === 'client'
  const isSignup = mode === 'signup'
  const sendCode = async () => {
    if (!ok || busyRef.current) return
    busyRef.current = true
    setError('')
    setBusy(true)
    try {
      const r = await publicPost('/auth/otp/send', { phone, role })
      setStep('otp')
      setResendIn(r?.data?.resendInSeconds ?? 30)
    } catch (e) {
      setError(errText(e))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }
  const verify = async (c = code) => {
    if (c.length !== 6 || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      const j = await userApi('/auth/otp/verify', { method: 'POST', body: { phone, role, otp: c } })
      userSession.set(j.data.accessToken)
      registerFCMToken({ forceUpdate: true, userId: j.data.user?.id }).catch(() => {})
      onDone?.(role)
    } catch (e) {
      setError(errText(e))
      setCode('')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }
  const pick = (r) => {
    setRole(r)
    setStep('phone')
    setCode('')
    setError('')
    setResendIn(0)
  }
  const modeSwitch = (
    <div className="grid grid-cols-2 rounded-xl bg-surface-2 p-1" role="tablist" aria-label="Account action">
      {[
        ['login', 'Log in'],
        ['signup', 'Sign up'],
      ].map(([k, label]) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={mode === k}
          onClick={() => {
            setMode(k)
            setError('')
          }}
          className={cx('h-9 rounded-lg text-[13.5px] font-bold transition', mode === k ? 'bg-ink text-white shadow-sm' : 'text-muted hover:text-text')}>
          {label}
        </button>
      ))}
    </div>
  )
  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-page">
      <div className="hidden lg:flex flex-col justify-between bg-ink p-12 text-white">
        <Link to="/">
          <Wordmark className="h-9" />
        </Link>
        <div className="flex flex-col gap-5 max-w-md">
          <img src={IMG.emblem} alt="" className="w-28" />
          <p className="font-serif font-bold text-[34px] leading-tight">{!role ? 'Verified advocates. Safe payments.' : isClient ? 'Legal help from a verified advocate.' : 'Grow your practice with verified client requests.'}</p>
          <p className="text-on-ink">{!role ? 'One account for clients and advocates. Log in or sign up with your mobile number.' : isClient ? 'Private chat, safe payments, released only when you confirm.' : 'Get verified once, receive requests in your district, and get paid to your wallet.'}</p>
        </div>
        <p className="text-[12px] text-on-ink-muted">Your number is never shown to anyone.</p>
      </div>
      <div className="flex flex-col">
        <div className="lg:hidden bg-ink px-5 py-5">
          <Link to="/">
            <Wordmark className="h-8" />
          </Link>
        </div>
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-sm flex flex-col gap-5">
            {step === 'role' ? (
              <>
                <Link to="/" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-text self-start">
                  <ArrowLeft className="size-4" /> Back to website
                </Link>
                {modeSwitch}
                <div>
                  <h1 className="font-serif font-bold text-[30px]">{isSignup ? 'Sign up' : 'Log in'}</h1>
                  <p className="text-muted text-[14px] mt-1">{isSignup ? 'Choose how you want to create your Vakeel Bhai account.' : 'Choose your account type to log in.'}</p>
                </div>
                {[
                  { key: 'client', img: IMG.clientAnanya, title: 'I am a Client', sub: 'Get legal help from a verified advocate' },
                  { key: 'advocate', img: IMG.advRohan, title: 'I am an Advocate', sub: 'Receive client requests and grow your practice' },
                ].map((r) => (
                  <button key={r.key} type="button" onClick={() => pick(r.key)} className="card p-4 flex items-center gap-4 text-left hover:border-ink transition">
                    <img src={r.img} alt="" className="size-14 rounded-full object-cover shrink-0" />
                    <span className="flex-1">
                      <span className="block text-[16px] font-bold">{r.title}</span>
                      <span className="block text-[13px] text-muted">{r.sub}</span>
                    </span>
                    <ChevronRight className="size-5 text-muted" />
                  </button>
                ))}
              </>
            ) : (
              <div className="flex items-center gap-2">
                {step === 'phone' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setStep('role')
                      setError('')
                      setCode('')
                    }}
                    className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-text mr-1">
                    <ArrowLeft className="size-4" /> Back
                  </button>
                ) : null}
                <img src={isClient ? IMG.clientAnanya : IMG.advRohan} alt="" className="size-7 rounded-full object-cover" />
                <span className="text-[13px] font-semibold text-gold-text">{isClient ? 'Client' : 'Advocate'}</span>
                <button type="button" onClick={() => pick(isClient ? 'advocate' : 'client')} className="ml-auto text-[13px] font-semibold text-muted hover:text-text">
                  {isClient ? 'I am an advocate' : 'I am a client'} →
                </button>
              </div>
            )}
            {step === 'role' ? null : step === 'phone' ? (
              <>
                {modeSwitch}
                <div>
                  <h1 className="font-serif font-bold text-[30px]">{isSignup ? 'Sign up' : 'Log in'}</h1>
                  <p className="text-muted text-[14px] mt-1">
                    {isSignup
                      ? `Create your ${isClient ? 'Client' : 'Advocate'} account with your mobile number. Already registered? Switch to Log in above.`
                      : `Enter your mobile number to log in as ${isClient ? 'Client' : 'Advocate'}. New here? Switch to Sign up — OTP works for both.`}
                  </p>
                </div>
                <form
                  className="flex flex-col gap-4"
                  onSubmit={(e) => {
                    e.preventDefault()
                    sendCode()
                  }}>
                  <Field label="Mobile number" prefix="+91" inputMode="tel" autoFocus maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} placeholder="10-digit mobile number" hint="We'll send a 6-digit code by SMS. No password needed." />
                  {error ? <Note tone="orange">{error}</Note> : null}
                  <Button type="submit" size="lg" disabled={!ok} loading={busy}>
                    {isSignup ? 'Sign up with OTP' : 'Get OTP'}
                  </Button>
                </form>
              </>
            ) : (
              <>
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setStep('phone')
                      setCode('')
                      setError('')
                      setResendIn(0)
                    }}
                    className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted mb-3">
                    <ArrowLeft className="size-4" /> Change number
                  </button>
                  <h1 className="font-serif font-bold text-[30px]">Enter the code</h1>
                  <p className="text-muted text-[14px] mt-1">
                    {isSignup ? 'Signing up' : 'Logging in'} as {isClient ? 'Client' : 'Advocate'} · Sent to +91 {phonePretty(phone)}
                  </p>
                </div>
                <form
                  className="flex flex-col gap-4"
                  onSubmit={(e) => {
                    e.preventDefault()
                    verify()
                  }}>
                  <Field
                    label="6-digit code"
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => {
                      const c = e.target.value.replace(/\D/g, '')
                      setCode(c)
                      if (c.length === 6) verify(c)
                    }}
                    hint={import.meta.env.DEV ? 'Development: OTP is 123456 (also printed in the API server log)' : undefined}
                  />
                  {error ? <Note tone="orange">{error}</Note> : null}
                  <Button type="submit" size="lg" disabled={code.length !== 6} loading={busy}>
                    Verify and continue
                  </Button>
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-muted">Didn't receive the code?</span>
                    <button
                      type="button"
                      disabled={busy || resendIn > 0}
                      onClick={sendCode}
                      className="font-semibold text-gold-text disabled:text-muted">
                      {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend OTP'}
                    </button>
                  </div>
                </form>
              </>
            )}
            <p className="text-[12px] text-muted">By continuing you agree to our <Link className="underline" to="/legal/terms">Terms</Link> and <Link className="underline" to="/legal/privacy">Privacy Policy</Link>.</p>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ---------------- shell ---------------- */

/** The bell: notifications from the API, live. */
function useNotices() {
  const [list, setList] = useState([])
  const [meta, setMeta] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [unread, setUnread] = useState(0)
  const load = useCallback(() => {
    userApi('/notifications?limit=25&page=1')
      .then((j) => (setList(j.data), setMeta(j.meta ?? null), setUnread(j.meta?.unread ?? 0)))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])
  const loadMore = useCallback(() => {
    if (!meta || meta.page >= meta.pages || loadingMore) return
    setLoadingMore(true)
    userApi('/notifications?limit=25&page=' + (meta.page + 1))
      .then((j) => {
        setList((prev) => {
          const seen = new Set(prev.map((x) => x.id))
          return [...prev, ...j.data.filter((x) => !seen.has(x.id))]
        })
        setMeta(j.meta ?? null)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }, [meta, loadingMore])
  useEffect(load, [load])
  useLive('user', { notification: load, reconnect: load })
  const markRead = () => {
    if (!unread) return
    userApi('/notifications/read', { method: 'POST', body: {} })
      .then((j) => (setUnread(j.data.unread), setList((l) => l.map((n) => ({ ...n, read: true })))))
      .catch(() => {})
  }
  return { list, meta, loading, loadingMore, loadMore, unread, markRead, reload: load }
}

function portalNoticeHref(link, base) {
  if (!link?.kind) return null
  const id = link.id ? '/' + link.id : ''
  if (link.kind === 'request') return '/app/requests' + id
  if (link.kind === 'case') return '/advocate/cases' + id
  if (link.kind === 'verification') return '/advocate/profile'
  if (link.kind === 'membership') return '/advocate/membership'
  if (link.kind === 'wallet') return base + '/wallet'
  if (link.kind === 'challan') return base + '/challan' + id
  if (link.kind === 'gst') return base + '/gst' + id
  if (link.kind === 'itr') return base + '/itr' + id
  if (link.kind === 'ticket') return base + '/help' + id
  if (link.kind === 'transfer') return base + '/transfers'
  if (link.kind === 'offers') return base + '/offers'
  return null
}

export function PortalShell({ nav, extraNav = [], user, userId, title: _title, onLogout, children, roleLabel }) {
  const loc = useLocation()
  const navTo = useNavigate()
  const base = loc.pathname.startsWith('/advocate') ? '/advocate' : '/app'
  const [menuOpen, setMenuOpen] = useState(false)
  const [bell, setBell] = useState(false)
  const { list: notices, meta: noticeMeta, loading: loadingNotices, loadingMore, loadMore, unread, markRead, reload } = useNotices()

  useEffect(() => {
    setMenuOpen(false)
  }, [loc.pathname])

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  useEffect(() => {
    registerFCMToken({ userId }).catch(() => {})
    let active = true
    let unsub = () => {}
    setupForegroundNotificationHandler(() => reload()).then((fn) => {
      if (active) unsub = fn
      else fn?.()
    })
    return () => {
      active = false
      unsub()
    }
  }, [userId, reload])

  const sideBody = (mobile = false) => (
    <>
      <Link to="/" className="px-2 mb-3 mt-1 flex items-center justify-between gap-2 shrink-0">
        <Wordmark className="h-7" />
        {mobile ? (
          <button type="button" onClick={() => setMenuOpen(false)} aria-label="Close menu" className="grid size-8 place-items-center rounded-lg text-on-ink hover:bg-ink-2">
            <X className="size-4" />
          </button>
        ) : null}
      </Link>
      <div className="flex-1 min-h-0 overflow-y-auto thin-scroll flex flex-col gap-0.5 -mx-1 px-1">
        {[...nav, ...extraNav].map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx('flex items-center gap-3 h-9 px-3 rounded-lg text-[14px] font-medium shrink-0', isActive ? 'bg-gold text-ink font-bold' : 'text-on-ink hover:bg-ink-2')}>
            <n.icon className="size-[18px] shrink-0" />
            <span className="truncate">{n.label}</span>
            {n.badge ? <span className="ml-auto rounded-full bg-ink-line px-2 text-[11px] font-bold">{n.badge}</span> : null}
          </NavLink>
        ))}
      </div>
      <div className="shrink-0 border-t border-ink-line pt-3 mt-2 flex items-center gap-3 px-1">
        {user.photoPath ? <SecureImage load={userFileUrl} path={user.photoPath} alt="" className="size-9 rounded-full object-cover ring-2 ring-gold shrink-0" /> : <Avatar photo={user.photo} size={36} ring />}
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-bold truncate">{user.name || 'New user'}</p>
          <p className="text-[11px] text-on-ink-muted">{roleLabel}</p>
        </div>
        <button onClick={onLogout} aria-label="Log out" className="grid size-9 place-items-center rounded-lg hover:bg-ink-2">
          <LogOut className="size-[18px]" />
        </button>
      </div>
    </>
  )

  return (
    <div className="min-h-screen bg-page lg:flex">
      <aside className="hidden lg:flex w-[248px] shrink-0 flex-col bg-ink text-white sticky top-0 h-screen overflow-hidden p-4">
        {sideBody(false)}
      </aside>
      {menuOpen ? (
        <div className="lg:hidden fixed inset-0 z-50 flex bg-ink/50" onMouseDown={(e) => e.target === e.currentTarget && setMenuOpen(false)}>
          <aside role="dialog" aria-modal="true" aria-label="Navigation menu" className="w-[270px] max-w-[82vw] flex flex-col bg-ink text-white h-full overflow-hidden p-4">
            {sideBody(true)}
          </aside>
        </div>
      ) : null}
      <div className="flex-1 min-w-0 flex flex-col pb-[72px] lg:pb-0">
        <header className="sticky top-0 z-30 bg-white border-b border-line">
          <div className="flex items-center gap-2.5 sm:gap-3 h-16 px-4 sm:px-6">
            <button type="button" onClick={() => setMenuOpen(!menuOpen)} aria-label="Menu" aria-expanded={menuOpen} className="lg:hidden grid size-10 place-items-center rounded-xl border border-line shrink-0">
              {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
            <Link to="/" className="lg:hidden shrink-0">
              <Wordmark dark={false} className="h-6 sm:h-7" />
            </Link>
            <div className="ml-auto flex items-center gap-2 shrink-0">
              <button onClick={() => { setBell(true); markRead() }} aria-label="Notifications" className="relative grid size-10 place-items-center rounded-xl border border-line">
                <Bell className="size-5" />
                {unread ? <span className="absolute top-2 right-2.5 size-2.5 rounded-full bg-gold ring-2 ring-white" /> : null}
              </button>
              {user.photoPath ? <SecureImage load={userFileUrl} path={user.photoPath} alt="" className="size-9 rounded-full object-cover ring-2 ring-gold shrink-0 lg:hidden" /> : <Avatar photo={user.photo} size={36} className="lg:hidden" />}
            </div>
          </div>
        </header>
        <main className="flex-1 w-full max-w-[1120px] mx-auto p-4 sm:p-6">{children}</main>
      </div>
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-line flex">
        {nav.filter((n) => n.mobile).map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx('relative flex-1 flex flex-col items-center gap-0.5 pt-2.5 pb-3 text-[11px]', isActive ? 'text-ink font-bold' : 'text-muted font-medium')}>
            {({ isActive }) => (
              <>
                {isActive ? <span className="absolute top-0 h-[3px] w-7 rounded-b bg-gold" /> : null}
                <n.icon className="size-[22px]" />
                {n.short ?? n.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <Modal open={bell} onClose={() => setBell(false)} title="Notifications">
        {loadingNotices && notices.length === 0 ? (
          <p className="text-muted text-[14px] py-6 text-center">Loading…</p>
        ) : notices.length === 0 ? (
          <p className="text-muted text-[14px] py-6 text-center">No notifications yet.</p>
        ) : (
          <>
            {notices.map((n) => {
              const href = portalNoticeHref(n.link, base)
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    if (href) {
                      setBell(false)
                      navTo(href)
                    }
                  }}
                  className={cx('w-full text-left flex gap-3 rounded-xl p-2 -mx-2 transition-colors', href ? 'hover:bg-page cursor-pointer' : 'cursor-default')}>
                  <span className="grid size-9 place-items-center rounded-lg bg-ink shrink-0">
                    <Bell className="size-4 text-gold" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-bold">{n.title}</p>
                    <p className="text-[13px] text-text-2">{n.body}</p>
                    <p className="text-[11px] text-muted mt-0.5">{ago(new Date(n.at).getTime())}</p>
                  </div>
                </button>
              )
            })}
            {noticeMeta && noticeMeta.page < noticeMeta.pages ? (
              <Button variant="line" size="sm" loading={loadingMore} onClick={loadMore} className="self-center mt-2">
                Load more
              </Button>
            ) : null}
          </>
        )}
      </Modal>
    </div>
  )
}

export function PageHead({ title, sub, back, backFallback, right }) {
  const nav = useNavigate()
  const loc = useLocation()
  const fallback = backFallback || (loc.pathname.startsWith('/advocate') ? '/advocate' : loc.pathname.startsWith('/app') ? '/app' : '/')
  const goBack = () => {
    if (typeof back === 'function') back()
    else if (back === true) {
      if (window.history.length > 1) nav(-1)
      else nav(fallback)
    } else nav(back)
  }
  return (
    <div className="flex flex-wrap items-start gap-3 mb-5">
      {back ? (
        <button type="button" onClick={goBack} aria-label="Back" className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-white hover:bg-page">
          <ArrowLeft className="size-5" />
        </button>
      ) : null}
      <div className="flex-1 min-w-0">
        <h1 className="text-[22px] font-bold leading-tight">{title}</h1>
        {sub ? <p className="text-[13.5px] text-muted mt-0.5">{sub}</p> : null}
      </div>
      {right}
    </div>
  )
}

export function TrustNote() {
  return (
    <p className="flex items-center gap-2 text-[12.5px] text-muted">
      <ShieldCheck className="size-4 text-green shrink-0" /> Every advocate's Bar Council documents are checked by our team. Payments are released only after the client confirms.
    </p>
  )
}

export function CouponBox({ typed, setTyped, code, onApply, onRemove, error, offer, offersPath = '/app/offers', loading = false }) {
  const apply = () => {
    const c = typed.trim().toUpperCase()
    if (c.length >= 3 && !loading) onApply(c)
  }
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-2">
        <input
          value={typed}
          disabled={!!code || loading}
          onChange={(e) => setTyped(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && !code && typed.trim().length >= 3 && (e.preventDefault(), apply())}
          maxLength={20}
          placeholder="Coupon code"
          aria-label="Coupon code"
          className="flex-1 min-w-0 h-10 rounded-xl border border-line-strong bg-white px-3 text-[13.5px] font-semibold tracking-wide outline-none focus:border-ink disabled:bg-surface-2"
        />
        {code ? (
          <Button type="button" size="sm" variant="line" onClick={onRemove}>
            Remove
          </Button>
        ) : (
          <Button type="button" size="sm" variant="line" loading={loading} disabled={typed.trim().length < 3} onClick={apply}>
            Apply
          </Button>
        )}
      </div>
      {error ? <p className="text-[12px] text-red">{error}</p> : null}
      {offer ? (
        <p className="text-[12px] font-semibold text-green">
          {offer.code ? offer.code + ' · ' : 'Applied automatically · '}
          {offer.title}
        </p>
      ) : offersPath ? (
        <Link to={offersPath} className="text-[12px] font-semibold text-gold-text self-start">
          See offers ›
        </Link>
      ) : null}
    </div>
  )
}
