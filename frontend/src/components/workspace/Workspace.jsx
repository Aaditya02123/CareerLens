import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react'
import { Code2, ArrowUpRight, Building2, UserRound, ShieldCheck, Layers, Users, BookOpen, Mail, Briefcase, History, Activity, ChartNoAxesColumn } from 'lucide-react'
import { organizationRequest as request } from '../../services/api/organizations'
import { myUsage } from '../../services/api/usage'
import Institution from '../auth/Institution'
import { roles } from '../auth/organizationRoles'
import Placement from './Placement'
import CompanyDrives from './CompanyDrives'
import Platform from './Platform'
import Lens from './Lens'
import './workspace.css'

const Coding = lazy(() => import('./Coding'))
const links = {
  coding: ['Coding assessments', Code2],
  dashboard: ['Student progress', ChartNoAxesColumn], sharing: ['Progress sharing', ShieldCheck],
  structure: ['Departments', Layers], members: ['People', Users], invite: ['Invitations', Mail],
  campaigns: ['Company drives', Briefcase], opportunities: ['Opportunities', Briefcase],
  reviews: ['Reviews', BookOpen], drives: ['Placement drives', Briefcase], history: ['Audit history', History],
  directory: ['Institutions', Building2], operations: ['Operations', Activity], usage: ['Usage & plans', ChartNoAxesColumn],
}
const menus = {
  organization_admin: ['dashboard','campaigns','coding','members','structure','invite','reviews','drives','history'],
  placement_officer: ['dashboard','campaigns','coding','drives','members','invite','reviews'],
  mentor: ['reviews','dashboard'], candidate: ['reviews','opportunities','coding','drives','sharing'], platform: ['directory','operations','usage','coding'],
}
const subscribe = notify => {
  window.addEventListener('popstate', notify)
  return () => window.removeEventListener('popstate', notify)
}
const search = () => window.location.search

export default function Workspace({ user, platform, onNavigate }) {
  const query = new URLSearchParams(useSyncExternalStore(subscribe, search))
  const id = query.get('org')
  const [revision, setRevision] = useState(0)
  return <Session key={[platform,id,revision].join(':')} user={user} platform={platform} id={id}
    view={query.get('view')} onNavigate={onNavigate} reload={() => setRevision(v => v+1)}/>
}

function Session({ user, platform, id, view, onNavigate, reload }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let active = true
    async function load() {
      const home = await request()
      const membership = home.memberships.find(m => String(m.id) === id && !m.suspended)
      if (platform ? !home.platform_admin : id !== null && !membership) throw new Error('This workspace is unavailable for your account.')
      const space = !platform && membership ? await request('/'+id) : null
      if (active) setData({ home, space })
    }
    load().catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [id, platform])

  async function run(_, path, method, body, message) {
    setBusy(true)
    setError('')
    setNotice('')
    let saved = false
    try {
      const result = await request(path, method, body)
      saved = true
      if (method === 'DELETE' && path === '/'+id+'/members/'+data.space.membership_id) {
        window.location.assign('/workspace')
        return
      }
      const space = await request('/'+id)
      setData({ ...data, space })
      setNotice(result?.delivery === 'inbox_only' ? 'Invitation saved. Email delivery failed.' : message)
    return result
    } catch (err) {
      if (saved || err.status === 403 || err.status === 404) setData(null)
      setError(saved ? 'Saved. Refresh to load the updated workspace.' : err.message)
    } finally { setBusy(false) }
  }

  if (!data) return error ? <section className="account-panel space-y-4">
    <p role="alert">{error}</p><button className="account-action" onClick={reload}>Retry</button>
    <a className="account-link" href="/">Back to overview</a>
  </section> : <p role="status">Checking workspace access…</p>
  const {home, space} = data
  const role = platform ? 'platform' : space?.role
  const pages = menus[role] || []
  const selected = pages.includes(view) ? view : pages[0]
  const lab = <Suspense fallback={<p role="status">Loading coding assessments...</p>}>
    <Coding scope={space?.organization.id || 0} space={space} />
  </Suspense>
  const Icon = platform ? ShieldCheck : space ? Building2 : UserRound
  const title = platform ? 'Platform administration' : space?.organization.name || user.name
  const label = platform ? 'Platform administrator' : roles[role] || 'Personal workspace'
  const status = platform ? 'Manage institutional access, system health and usage.'
    : role === 'mentor' ? space.reviews.filter(r => r.submission && !r.feedback).length + ' submissions awaiting feedback'
    : role === 'candidate' ? space.reviews.filter(r => !r.submission).length + ' open assignments'
    : space ? space.members.filter(m => m.role === 'candidate').length + ' candidates · ' + space.cohorts.length + ' cohorts'
    : 'Your résumé, opportunities and practice in one place.'
  const base = platform ? '/platform' : space ? '/workspace?org='+id : '/workspace'
  return <div className="studio">
    <div className="studio-bar">
      <label><Icon size={18}/><span className="sr-only">Switch workspace</span>
        <select value={base} onChange={e => window.location.assign(e.target.value)}>
          <option value="/workspace">Personal workspace</option>
          {home.memberships.map(m => <option key={m.id} disabled={m.suspended} value={'/workspace?org='+m.id}>
            {m.name} · {roles[m.role]} · #{m.id}{m.suspended ? ' (suspended)' : ''}
          </option>)}
          {home.platform_admin && <option value="/platform">Platform administration</option>}
        </select>
      </label>
      <a href="/account?tab=organizations">Memberships{home.invitations.length ? ' ('+home.invitations.length+')' : ''} <ArrowUpRight size={15}/></a>
    </div>
    <header className="studio-cover"><Lens/>
      <div><p>{label}</p><h2 className="font-display">{title}</h2><span>{status}</span></div>
    </header>
    {pages.length ? <div className="studio-body">
      <nav aria-label={label}>
        {pages.map(key => {
          const [name, Glyph] = links[key]
          return <a key={key} aria-current={selected === key ? 'page' : undefined}
            href={base+(platform ? '?' : '&')+'view='+key} onClick={e => {
              if (busy) { e.preventDefault(); return }
              if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
              e.preventDefault()
              window.history.pushState({}, '', e.currentTarget.href)
              window.dispatchEvent(new PopStateEvent('popstate'))
              setError('')
              setNotice('')
            }}><Glyph size={17}/>{name}</a>
        })}
        <button disabled={busy} onClick={reload}>Refresh</button>
      </nav>
      <div className="min-w-0">
        {selected === 'coding' ? lab : platform ? <Platform key={selected} view={selected}/> : <fieldset disabled={busy} className="min-w-0 space-y-4">
          {busy && <p role="status">Saving…</p>}
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          {['dashboard','sharing','invite'].includes(selected) &&
            <Placement key={selected+role} view={selected} space={space} run={run}/>}
          {['campaigns','opportunities'].includes(selected) &&
            <CompanyDrives key={id+role} space={space} onNavigate={onNavigate}/>}
          {!['dashboard','sharing','campaigns','opportunities'].includes(selected) &&
            <Institution key={selected+role} view={selected} space={space} run={run}/>}
        </fieldset>}
      </div>
    </div> : view === 'coding' ? <><a className="account-link" href="/workspace">Back to personal workspace</a>{lab}</> :
      <Personal onNavigate={onNavigate} reload={reload}/>}
  </div>
}

function Personal({ onNavigate, reload }) {
  const [usage, setUsage] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    myUsage().then(data => { if (active) setUsage(data) }).catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [])
  return <>
    <nav className="studio-tools" aria-label="Personal tools">
      {['Resume','Jobs','Roadmap','Interviews'].map((name,i) =>
        <button key={name} onClick={() => onNavigate(name)}>
          <span>0{i+1}<ArrowUpRight size={19}/></span>
          <strong className="font-display">{name}</strong>
          {['Review your skills','Compare opportunities','Plan your learning','Practice and review'][i]}
        </button>)}
    </nav>
    <a className="account-panel flex items-center gap-3" href="/workspace?view=coding"><Code2/>Coding assessments<ArrowUpRight size={16}/></a>
    {error ? <p role="alert">{error} <button className="account-link" onClick={reload}>Retry</button></p>
      : usage ? <section className="account-panel"><h2 className="font-medium">Activity · {usage.period} UTC</h2>
        <div className="mt-4 flex flex-wrap gap-6">{[['analyses','Résumé analyses'],['interviews','AI interviews'],['discoveries','Job searches']].map(([key,label]) =>
          <p key={key}><strong className="mr-2 text-2xl">{usage.metrics[key].used}</strong>{label}</p>)}</div>
      </section> : <p role="status">Loading activity…</p>}
  </>
}
