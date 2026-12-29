import { useEffect, useState } from 'react'
import { KeyRound, Monitor } from 'lucide-react'
import { authRequest, logout } from '../../services/api/auth'
import { clearSession } from '../../services/api/session'
import PersonalData from './PersonalData'
import Organizations from './Organizations'
import PasswordField from './PasswordField'

const choices = {
  'change-password': ['Change password', 'All devices will be signed out.', 'Password changed. Sign in again.'],
  deactivate: ['Deactivate account', 'Access stops immediately. Reactivate by email to recover your data.', 'Account deactivated.'],
  account: ['Delete account', 'Your account and personal workspace data will be permanently deleted. Type DELETE to confirm.', 'Account deleted.'],
}

function deviceName(agent) {
  const browser = /Edg\//.test(agent) ? 'Edge' : agent.match(/Firefox|Chrome|Safari|Opera/)?.[0]
  const system = agent.match(/Android|Windows|iPhone|iPad|Mac OS X|Linux/)?.[0]
  return [browser, system].filter(Boolean).join(' on ') || agent || 'Unknown device'
}

export default function AccountSettings({ user, notice, onDone }) {
  const [tab, setTab] = useState(() => ({organizations:2,privacy:1}[new URLSearchParams(window.location.search).get('tab')] || 0))
  const [sessions, setSessions] = useState(null)
  const [mode, setMode] = useState('change-password')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState(notice)
  const [reload, setReload] = useState(0)
  const [title, hint, done] = choices[mode]
  useEffect(() => {
    let active = true
    authRequest('sessions', null, 'GET', true)
      .then(data => { if (active) setSessions(data) })
      .catch(() => { if (active) setSessions([]) })
    return () => { active = false }
  }, [reload])

  async function run(action) {
    if (busy) return
    setBusy(true)
    setError('')
    setFeedback('')
    try { await action() }
    catch (err) { setError(err.message || 'Please try again.') }
    finally { setBusy(false) }
  }

  function manage(event) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    if (data.new_password?.length < 12) return setError('Choose at least 12 characters.')
    if (mode === 'account' && data.confirm !== 'DELETE') return setError('Type DELETE to confirm.')
    delete data.confirm
    run(async () => {
      await authRequest(mode, data, mode === 'account' ? 'DELETE' : 'POST', true)
      onDone(done)
      clearSession()
    })
  }

  return <div className="mx-auto max-w-5xl space-y-5 py-5">
    <h2 className="font-display text-3xl tracking-tight">{['Account security', 'Data and privacy', 'Organizations'][tab]}</h2>
    <div className="inline-flex flex-wrap rounded-3xl bg-[var(--cl-surface-soft)] p-1 text-sm">
      {['Security', 'Files & privacy', 'Organizations'].map((name, index) => <button key={name} disabled={busy}
        onClick={() => { setTab(index); setError(''); setFeedback('') }}
        aria-pressed={tab === index}
        className="rounded-full px-3 sm:px-5 py-2 aria-pressed:bg-[var(--cl-surface)] aria-pressed:shadow-sm">{name}</button>)}
    </div>
    <p className="break-all text-[var(--cl-muted)]">{user.name} &middot; {user.email}</p>
    {error && <p role="alert" className="text-[var(--cl-danger)]">{error}</p>}
    {feedback && <p role="status">{feedback}</p>}
    {tab === 2 ? <Organizations/> : tab === 1 ? <PersonalData/> : <div className="grid items-start gap-5 lg:grid-cols-2">
      <section className="account-panel space-y-5">
        <h3 className="flex items-center gap-3 text-xl font-medium"><Monitor size={20}/> Active sessions</h3>
        {!sessions ? <p role="status">Loading sessions...</p> : !sessions.length ?
          <button className="account-link" onClick={() => { setSessions(null); setReload(n => n + 1) }}>Retry loading devices</button> :
          sessions.map(s => <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cl-border)] pt-4">
            <div className="min-w-0 space-y-1 text-xs text-[var(--cl-muted)]">
              <p className="break-words text-base font-medium text-[var(--cl-text)]">{deviceName(s.device)}</p>
              {s.current && <strong>This device</strong>}
              <p>Signed in {new Date(s.created * 1000).toLocaleString()}</p>
              <p>Last active {new Date(s.last_used * 1000).toLocaleString()}</p>
            </div>
            <button disabled={busy} className="account-link" onClick={() => run(async () => {
              if (s.current) return logout()
              await authRequest('sessions/' + encodeURIComponent(s.id), null, 'DELETE', true)
              setSessions(items => items.filter(item => item.id !== s.id))
              setFeedback('Device signed out.')
            })}>{s.current ? 'Sign out' : 'Revoke'}</button>
          </div>)}
        <button disabled={busy} className="account-action w-full" onClick={() => run(() => logout(true))}>Sign out all devices</button>
      </section>
      <section className="account-panel space-y-5">
        <h3 className="flex items-center gap-3 text-xl font-medium"><KeyRound size={20}/> {title}</h3>
        <p className="text-[var(--cl-muted)]">{hint}</p>
        <form key={mode} onSubmit={manage} className="space-y-4">
          <input type="hidden" autoComplete="username" value={user.email}/>
          <PasswordField name="current_password" label="Current password" />
          {mode === 'change-password' && <PasswordField name="new_password" label="New password" fresh/>}
          {mode === 'account' && <label>Confirmation<input required name="confirm" autoComplete="off"/></label>}
          <button className="account-action w-full" disabled={busy}>{busy ? 'Please wait...' : title}</button>
        </form>
        <div className="flex flex-wrap gap-4 border-t border-[var(--cl-border)] pt-4 text-sm">
          {Object.keys(choices).filter(key => key !== mode).map(key =>
            <button key={key} className={'account-link ' + (key === 'account' ? 'text-[var(--cl-danger)]' : '')}
              disabled={busy} onClick={() => { setMode(key); setError(''); setFeedback('') }}>{choices[key][0]}</button>)}
        </div>
      </section>
    </div>}
  </div>
}
