import { useEffect, useState } from 'react'
import { Building2, ShieldCheck } from 'lucide-react'
import { organizationRequest as request } from '../../services/api/organizations'
import Institution from './Institution'

import { roles } from './organizationRoles'

export default function Organizations() {
  const [home, setHome] = useState(null)
  const [space, setSpace] = useState(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    request().then(data => { if (active) setHome(data) })
      .catch(err => { if (active) setError(err.message) })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [])

  async function run(id, path, method, body, message) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    let changed = false
    try {
      if (method) {
        const result = await request(path, method, body)
        changed = true
        if (path === '') id = result.id
        if (result?.delivery === 'inbox_only') message = 'Invitation saved. Email delivery failed.'
        setNotice(message)
      }
      setSpace(null)
      const latest = await request()
      setHome(latest)
      if (id && latest.memberships.some(m => m.id === id && !m.suspended)) {
        setSpace(await request('/' + id))
      }
    } catch (err) {
      if (changed) setHome(null)
      setError(err.message)
    } finally { setBusy(false) }
  }

  return <fieldset disabled={busy} className="min-w-0 space-y-5">
    <p className="flex items-start gap-2 text-sm text-[var(--cl-muted)]">
      <ShieldCheck size={18} className="shrink-0"/> Your personal files and interviews stay private. Share only work you submit for an assigned review.
    </p>
    {busy && <p role="status">Updating organizations…</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="text-[var(--cl-danger)]">{error} <button className="account-link" onClick={() => run()}>Refresh</button></p>}
    {home && <>
      {home.invitations.map(inv => <section key={inv.id} className="account-panel space-y-3">
        <h3 className="text-xl font-medium break-words">{inv.name} · {roles[inv.role]}</h3>
        <p>Confirm the institution before joining. Accepting shares your name and enrollment. Expires {new Date(inv.expires * 1000).toLocaleDateString()}.</p>
        <div className="flex gap-4">{[true, false].map(accept => <button key={String(accept)}
          className={accept ? 'account-action' : 'account-link'}
          onClick={() => run(accept && inv.organization_id, '/'+inv.organization_id+'/invitations/'+inv.id+'/respond',
            'POST', { accept }, accept ? 'Membership active.' : 'Invitation declined.')}>
          {accept ? 'Accept invitation' : 'Decline'}</button>)}</div>
      </section>)}
      <section className="account-panel space-y-4">
        <a href="/workspace" className="account-link">Open workspace switcher</a>
        <h3 className="flex gap-2 items-center text-xl font-medium"><Building2 size={21}/> Your institutions</h3>
        {!home.memberships.length && <p>When an institution invites your verified email, review its invitation here.</p>}
        <div className="grid gap-3 sm:grid-cols-2">{home.memberships.map(m =>
          <div key={m.id} className="grid gap-2"><button className="rounded-2xl border border-[var(--cl-border)] p-4 text-left break-words aria-pressed:bg-[var(--cl-surface-soft)] aria-pressed:border-current"
            disabled={m.suspended} aria-pressed={space?.organization.id === m.id} onClick={() => run(m.id)}>
            <strong className="block">{m.name}</strong>{roles[m.role]} {m.suspended && '· Suspended'}
          </button>{!m.suspended && <a className="account-link" href={'/workspace?org='+m.id}>Open workspace</a>}</div>)}</div>
        <details><summary className="cursor-pointer font-medium">Register an institution</summary>
          <form className="mt-4 grid gap-3 items-end sm:grid-cols-2" onSubmit={e => {
            e.preventDefault()
            run(null, '', 'POST', Object.fromEntries(new FormData(e.currentTarget)), 'Institution registered.')
          }}>
            <label>Institution name<input name="name" required maxLength={120}/></label>
            <label>Institution type<select name="kind"><option value="university">University</option>
              <option value="college">College</option><option value="training_institute">Training institute</option></select></label>
            <button className="account-action">Create organization</button>
          </form>
        </details>
      </section>
      {space && <Institution key={space.organization.id} space={space} run={run}/>}
    </>}
  </fieldset>
}
