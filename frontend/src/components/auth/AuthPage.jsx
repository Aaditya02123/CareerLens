import { useEffect, useState } from 'react'
import { ArrowRight, ShieldCheck, X } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { authRequest } from '../../services/api/auth'
import { clearSession } from '../../services/api/session'
import PasswordField from './PasswordField'
import AccountSettings from './AccountSettings'
import './auth.css'

const forms = {
  login: ['Sign in to CareerLens', 'Sign in'],
  register: ['Create your account', 'Create account', 'Verify your email before signing in.'],
  'forgot-password': ['Reset your password', 'Send reset link'],
  'resend-verification': ['Verify your email', 'Send verification link'],
  'request-reactivation': ['Reactivate your account', 'Send reactivation link'],
  'verify-email': ['Confirm your email', 'Verify email', 'Enter the password you chose when signing up.'],
  'reset-password': ['Choose a new password', 'Reset password', 'This signs you out on every device.'],
  reactivate: ['Welcome back', 'Reactivate account', 'Set a new password to restore access.'],
}
const actions = new Map([['verify', 'verify-email'], ['reset', 'reset-password'], ['reactivate', 'reactivate']])

export default function AuthPage({ initialMode = 'login', isModal, onClose }) {
  const { user, login } = useAuth()
  const [link, setLink] = useState(() => {
    if (isModal || window.location.pathname !== '/account') return null
    const params = new URLSearchParams(window.location.hash.slice(1))
    const mode = actions.get(params.get('action'))
    return mode ? { mode, token: params.get('token') } : null
  })
  const [mode, setMode] = useState(link?.mode || initialMode)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (link) window.history.replaceState(window.history.state, '', window.location.pathname)
  }, [link])
  const signup = mode === 'register'
  const primary = signup || mode === 'login'
  const fresh = signup || (link && mode !== 'verify-email')
  const [title, button, hint] = forms[mode]

  function switchTo(next, message = '') {
    setError('')
    setNotice(message)
    setLink(null)
    setMode(next)
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setError('')
    setNotice('')
    if (data.email) data.email = data.email.trim()
    if (signup && !data.name.trim()) return setError('Enter your full name.')
    if (fresh && data.password.length < 12) return setError('CareerLens requires a secure password of at least 12 characters.')
    if (link && !link.token) return setError('This link is incomplete. Request another email.')
    setBusy(true)
    try {
      if (mode === 'login') return await login(data.email, data.password)
      if (link) data.token = link.token
      const response = await authRequest(mode, data)
      if (link && fresh) clearSession()
      switchTo('login', response.message)
    } catch (err) {
      setError(err.message || 'Unable to connect. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (user && !link) return <AccountSettings user={user} notice={notice} onDone={message => switchTo('login', message)} />
  return <section className={'account-panel relative mx-auto ' + (isModal ? 'w-full' : 'my-6 max-w-lg')}>
    {isModal && <button aria-label="Close" className="absolute right-5 top-5 p-2" onClick={onClose}><X size={18}/></button>}
    <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-[#dffaff] px-3 py-1.5 text-xs font-semibold tracking-wide text-[#103943]">
      <ShieldCheck size={16}/> CareerLens account
    </div>
    <h2 id={isModal ? 'auth-modal-heading' : undefined} className="font-display text-3xl tracking-tight sm:text-4xl">{title}</h2>
    {hint && <p className="mt-2 text-[var(--cl-muted)]">{hint}</p>}
    {primary && <div role="tablist" aria-label="Account access" className="mt-6 flex rounded-full bg-[var(--cl-surface-soft)] p-1">
      {['login','register'].map(item => <button key={item} type="button" role="tab" disabled={busy}
        aria-selected={mode === item} onClick={() => switchTo(item)}
        className="flex-1 rounded-full py-2.5 font-medium aria-selected:bg-[var(--cl-surface)] aria-selected:shadow-sm">
        {item === 'login' ? 'Sign in' : 'Create Account'}
      </button>)}
    </div>}
    {notice && <p role="status" className="mt-4 rounded-xl bg-[var(--cl-surface-soft)] p-4">{notice}</p>}
    <form key={mode} onSubmit={submit} className="mt-6 space-y-4">
      {signup && <label>Full Name<input name="name" required autoComplete="name" maxLength={255}/></label>}
      {!link && <label>Email Address<input name="email" required type="email" autoComplete="username" maxLength={254}/></label>}
      {(primary || link) && <PasswordField fresh={fresh} label={link && fresh ? 'New password' : 'Password'}/>}
      {mode === 'login' && <button type="button" disabled={busy} className="account-link" onClick={() => switchTo('forgot-password')}>Forgot password?</button>}
      {error && <p role="alert" className="text-[var(--cl-danger)]">{error}</p>}
      <button className="account-action w-full" data-testid="auth-submit-btn" disabled={busy}>
        {busy ? 'Please wait...' : button}<ArrowRight size={17}/>
      </button>
    </form>
    <div className="mt-5 flex flex-wrap justify-center gap-x-5 gap-y-3 text-sm text-[var(--cl-muted)]">
      {primary ? <>
        <button disabled={busy} className="account-link" onClick={() => switchTo('resend-verification')}>Resend verification</button>
        <button disabled={busy} className="account-link" onClick={() => switchTo('request-reactivation')}>Reactivate account</button>
      </> : <button disabled={busy} className="account-link" onClick={() => switchTo('login')}>{user ? 'Back to account' : 'Back to sign in'}</button>}
    </div>
  </section>
}
