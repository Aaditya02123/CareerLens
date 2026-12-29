import { useImperativeHandle, useState } from 'react'
import { applications, fetchJob, jobRequest, trackJob } from '../../services/api/jobs'
import { backgroundEnabled, submitTask } from '../../services/api/tasks'
import JobCard from './JobCard'

const field = 'rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface)] px-3 py-2 text-sm text-[var(--cl-text)]'
const action = 'cv6-btn cv6-btn--dark px-4 py-2 text-sm disabled:opacity-50'
const transitions = {
  saved: ['saved', 'applied', 'rejected'],
  applied: ['applied', 'interview', 'withdrawn', 'rejected'],
  interview: ['interview', 'offer', 'withdrawn', 'rejected'],
  offer: ['offer','accepted','declined'], accepted:['accepted'], declined:['declined'], withdrawn:['withdrawn'], rejected: ['rejected'],
}
const boards = ['LinkedIn', 'Naukri', 'Indeed', 'Unstop', 'Adzuna']

export default function LiveDiscovery({ ref, resume, onSelect, onActive }) {
  const [roles, setRoles] = useState([])
  const [term, setTerm] = useState(resume?.profile?.title || '')
  const [location, setLocation] = useState('India')
  const [mode, setMode] = useState('')
  const [platform, setPlatform] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [data, setData] = useState(null)
  const [level, setLevel] = useState('')
  const [filter,setFilter]=useState('')
  const [tracker, setTracker] = useState([])
  const [prompt, setPrompt] = useState(null)
  const [tracking, setTracking] = useState(false)
  const [notice, setNotice] = useState('')

  async function search(suggest = false, refresh = false, schedule = false) {
    if (!resume) return
    setError('')
    setBusy(true)
    try {
      const query = [...roles, term.trim()].filter(Boolean).join(',')
      if (!suggest && query.split(',').filter(q => q.trim()).length > 5) {
        throw new Error('Choose up to five titles. Remove a suggestion to add another.')
      }
      if (schedule) {
        await submitTask({ kind: 'discovery', resource: resume.id, delay: 3600, options: {
          custom_query: query, location, work_mode: mode, sources: platform ? [platform] : [], force_refresh: true,
        } })
        setNotice('Search scheduled in one hour. Stay signed in and open Tasks for the results.')
        return
      }
      const result = await jobRequest('/jobs/' + (suggest ? 'roles' : 'discover') + '/resumes/' + resume.id,
        suggest ? {} : {
          custom_query: query, location, work_mode: mode,
          sources: platform ? [platform] : [], force_refresh: refresh,
        })
      setRoles(result.roles)
      setTerm('')
      if (suggest || !query) setLevel(result.experience_level)
      if (!suggest) {
        setData(result)
        onActive(true)
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function showTracker(items) {
    const rows = await Promise.all(items.map(async item => {
      const local = data?.results.find(row => row.job_id === item.job_id)?.job
      try {
        const job = local || await fetchJob(item.job_id)
        return { ...item, job, title: [job.title, job.company].filter(Boolean).join(' · ') }
      } catch {
        return item
      }
    }))
    setTracker(rows)
  }

  async function update(job, status) {
    setTracking(true)
    setNotice('')
    setFilter('')
    try {
      const latest = await applications()
      const existing = latest.find(item => item.job_id === job.id)
      if (existing && (status === 'saved' || (status === 'applied' && existing.status !== 'saved'))) {
        setNotice('Already tracked as ' + existing.status)
      } else {
        await trackJob(job.id, status, existing)
        setNotice(job.title + ' · ' + status)
      }
      setPrompt(null)
      await showTracker(await applications())
    } catch (e) {
      setNotice(e.message)
    } finally {
      setTracking(false)
    }
  }

  useImperativeHandle(ref,()=>({save:job=>update(job,'saved'),apply:setPrompt}))
  const impact = data?.impact
  return (
    <div className="space-y-5 text-sm text-[var(--cl-text)]">
      <form className="space-y-4 rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5"
        onSubmit={e => { e.preventDefault(); search() }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl">Find live jobs for my résumé</h2>
          <button type="button" className={field} disabled={busy || !resume} onClick={() => search(true)}>Suggest roles</button>
        </div>
        {!resume && <p>Analyze a document in Resume to enable live matching. You can still track catalog jobs.</p>}
        <fieldset disabled={busy} className="space-y-3">
          <div hidden={!resume} className="flex flex-wrap items-center gap-2">
            {level && <span>{level}</span>}
            {roles.map(role => <span key={role} className="ml-2">
              <button type="button" title="Edit title" onClick={() => {
                setTerm([term, role].filter(Boolean).join(', '))
                setRoles(roles.filter(r => r !== role))
              }}>{role}</button>
              <button type="button" key={role} className="rounded-full bg-[var(--cl-accent-soft)] px-3 py-1"
              aria-label={'Remove ' + role} onClick={() => { setRoles(roles.filter(r => r !== role)); setLevel('') }}>×</button></span>)}
          </div>
          <div hidden={!resume} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr]">
            <input className={field} aria-label="Job titles" placeholder="Titles separated by commas, or leave blank for AI" value={term}
              maxLength={400} onChange={e => setTerm(e.target.value)} />
            <input className={field} aria-label="Live job location" placeholder="Location" value={location} onChange={e => setLocation(e.target.value)} />
            <select className={field} aria-label="Work mode" value={mode} onChange={e => setMode(e.target.value)}>
              <option value="">All work modes</option><option value="remote">Remote</option><option value="onsite">Onsite</option><option value="hybrid">Hybrid</option>
            </select>
            <select className={field} aria-label="Platform" value={platform} onChange={e => setPlatform(e.target.value)}>
              <option value="">Adzuna / configured providers</option>
              {boards.map(b => <option key={b} value={b.toLowerCase()}>{b}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {resume && backgroundEnabled && <button type="button" disabled={busy} className="file-control"
              onClick={() => search(false, false, true)}>Run in one hour</button>}
            <button disabled={!resume} className={action}>{busy ? 'Working…' : 'Find live jobs'}</button>
            {data && <button type="button" onClick={() => search(false, true)}>Refresh live results</button>}
            {data && <button type="button" onClick={() => { setData(null); onActive(false) }}>Back to catalog</button>}
            <button type="button" onClick={async () => {
              try {
                const items = await applications()
                await showTracker(items)
                setNotice(items.length ? '' : 'No applications tracked yet.')
              } catch (e) { setNotice(e.message) }
            }}>My applications</button>
          </div>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {data?.warnings.map(w => <p key={w} className="text-xs text-[var(--cl-muted)]">{w}</p>)}
      </form>
      {notice && <p role="status">{notice}</p>}
      {tracker.length > 0 && <details className={field} open>
        <summary className="cursor-pointer">My applications ({tracker.length})</summary>
        <label className="mt-3 block">Filter applications <select className={field} value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="">All statuses</option>{Object.keys(transitions).map(status=><option key={status}>{status}</option>)}
        </select></label>
        {filter && !tracker.some(r=>r.status===filter) && <p>No records in this status.</p>}
        {tracker.filter(item=>!filter || item.status===filter).map(item => <div key={item.id} className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <button className="account-link" disabled={!item.job} onClick={()=>onSelect(item.job)}>{item.title || 'Job #' + item.job_id}</button>
          <span>{item.job?.source} · {item.updated_at?.slice(0,10)}</span>
          <button disabled={tracking} onClick={async()=>{
            if (!window.confirm('Remove this tracking record? The employer will not be contacted.')) return
            setTracking(true)
            try {
              await jobRequest('/applications/'+item.id,undefined,'DELETE')
              setTracker(rows=>rows.filter(r=>r.id!==item.id))
              setNotice('Removed from tracking.')
            } catch(err) {setNotice(err.message)}
            finally {setTracking(false)}
          }}>Remove</button>
          <select className={field} aria-label={'Application status ' + item.job_id} disabled={tracking} value={item.status}
            onChange={e => update({ id: item.job_id, title: 'Application' }, e.target.value)}>
            {transitions[item.status].map(s => <option key={s}>{s}</option>)}
          </select>
        </div>)}
      </details>}
      {prompt && <div role="status" className="fixed bottom-5 right-5 z-50 max-w-[90vw] space-y-3 rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 shadow-xl">
        <p>Did you submit your application for {prompt.title}?</p>
        <button className={action} disabled={tracking} onClick={() => update(prompt, 'applied')}>Yes, track as applied</button>
        <button className="ml-3" onClick={() => setPrompt(null)}>Dismiss</button>
      </div>}
      {impact?.skills.length > 0 && <p className="cv6-cyan-field rounded-xl p-4">
        Most frequent required gaps · {impact.skills.join(' and ')}. With semantic scores unchanged,
        closing these gaps could move {impact.additional_ready} of {data.results.length} roles into Ready now.
      </p>}
      {data && !data.results.length && <p>No live listings matched. Try another title or location.</p>}
      {['Ready now', '1–2 week stretch', 'Long-term target'].map(band => {
        const rows = data?.results.filter(r => r.readiness === band)
        return rows?.length ? <section key={band} className="space-y-3">
          <h3 className="text-lg font-semibold">{band} · {rows.length}</h3>
          {rows.map(row => <JobCard key={row.job_id} job={row.job} recommendation={row} onSelect={onSelect}
            onApply={setPrompt} onSave={job => update(job, 'saved')} />)}
        </section> : null
      })}
    </div>
  )
}
