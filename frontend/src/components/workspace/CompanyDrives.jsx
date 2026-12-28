import { useEffect, useState } from 'react'
import { ArrowUpRight, Plus } from 'lucide-react'
import { organizationRequest as request } from '../../services/api/organizations'
import DriveEditor from './DriveEditor'

const panel = 'account-panel space-y-4 min-w-0 wrap-anywhere'
const title = 'font-display text-2xl'
const date = seconds => new Date(seconds*1000).toLocaleString()
const outcomes = {pending:'Pending', shortlisted:'Shortlisted', selected:'Selected', not_selected:'Not selected', withdrawn:'Withdrawn'}

function Progress({ student }) {
  const {coverage,completed,total,attempts,interviews} = student
  return <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4">
    {[
      ['Résumé coverage',coverage == null ? 'Unavailable' : coverage+'%'],
      ['Plan progress',coverage == null ? completed+' completed' : completed+' / '+total],
      ['Practice scores',attempts.map(a=>a.score+'%').join(' → ') || 'No attempts'],
      ['Interview scores',interviews.map(v=>v==null?'Unscored':v+' / 5').join(' → ') || 'No scores available'],
    ].map(([label,value])=><div key={label}>
      <dt className="text-sm text-[var(--cl-muted)]">{label}</dt><dd className="font-semibold mt-1">{value}</dd>
    </div>)}
  </dl>
}

function Decision({ student, update }) {
  return <div className="border-t border-[var(--cl-border)] pt-3 space-y-3">
    <p>Company outcome · <strong>{outcomes[student.outcome] || 'No decision recorded'}</strong>{student.source && ' · '+student.source}</p>
    {update && <details>
      <summary className="cursor-pointer">Record company decision</summary>
      <form className="grid md:grid-cols-2 gap-3 mt-3" onSubmit={e=>{
        e.preventDefault()
        update({action:'outcome',member_id:student.member_id,...Object.fromEntries(new FormData(e.currentTarget))})
      }}>
        <label>Outcome<select name="outcome" defaultValue={student.outcome || 'pending'}>
          {Object.entries(outcomes).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select></label>
        <label>Source · visible to student<input required maxLength={130} name="source" defaultValue={student.source || ''}/></label>
        <button className="account-action">Save decision</button>
      </form>
    </details>}
  </div>
}

function Journey({ drive, update, onNavigate }) {
  const s=drive.students[0], spec=drive.requirements
  const next=s.attempts.length+1
  return <>
    <section className={panel}>
      <h3 className={title}>Your preparation</h3>
      <Progress student={s}/>
      <Decision student={s}/>
      <p>Officers see drive tasks and assessment scores. Sharing résumé coverage and interview scores is optional under Progress sharing.</p>
    </section>
    <section className={panel}>
      <h3 className={title}>Preparation roadmap</h3>
      {s.coverage==null ? <button className="account-link" onClick={()=>onNavigate('Resume')}>Analyze a résumé to personalize this plan</button>
        : <p>Skills in your latest analysis · {s.matched.join(', ') || 'No matches yet'}</p>}
      {s.roadmap.map(item=><div key={item.skill} className="border-t border-[var(--cl-border)] pt-4 space-y-2">
        <label className="privacy-choice"><input type="checkbox" disabled={!drive.active} checked={item.done}
          onChange={e=>update({action:'complete',skill:item.skill,done:e.target.checked})}/>
          {item.skill}{item.status==='partial' && ' · Related evidence'} {item.minimum!=null && ' · '+item.minimum+'–'+item.maximum+' hours'}
        </label>
        <div className="flex flex-wrap gap-3">{item.links.map(link=>
          <a className="account-link" href={link.url} target="_blank" rel="noopener noreferrer" key={link.url}>{link.title} ↗</a>)}</div>
      </div>)}
      {drive.active && <div className="flex flex-wrap gap-2">{s.practice_roles.map((skill,i)=>
        <button key={skill} className="account-action" onClick={()=>onNavigate('Interviews',{practiceTopic:{skill}})}>
          Practice interview · {spec.roles[i]} <ArrowUpRight size={16}/></button>)}</div>}
    </section>
    <section className={panel}>
      <h3 className={title}>Practice assessment · {s.attempts.length} of {spec.attempts} attempts used</h3>
      {drive.active && next<=spec.attempts && <form key={next} className="space-y-5" onSubmit={e=>{
        e.preventDefault()
        const data=new FormData(e.currentTarget)
        update({action:'submit',attempt:next,answers:spec.questions.map((_,i)=>Number(data.get('q'+i)))})
      }}>
        {spec.questions.map((q,i)=><label key={i}>{i+1}. {q.prompt}
          <select required name={'q'+i} defaultValue=""><option disabled value="">Select an answer</option>
            {q.options.map((option,j)=><option key={j} value={j}>{option}</option>)}
          </select></label>)}
        <button className="account-action">Submit attempt {next}</button>
      </form>}
    </section>
  </>
}

function Drive({ drive, personal, update, onNavigate }) {
  const spec=drive.requirements
  return <>
    <section className={panel}>
      <h2 className="font-display text-3xl">{drive.company}</h2>
      <p>{drive.roles.join(' · ')} · {drive.active?'Due '+date(drive.deadline):'Closed'}</p>
      <div className="grid gap-4 md:grid-cols-2">
        {[['Eligibility',spec.eligibility],['Assessment framework',spec.framework],['Required skills',spec.skills.join(', ')],
          ['Preparation topics',spec.topics.join(', ')]].map(([k,v])=>
          <div key={k}><strong>{k}</strong><p className="whitespace-pre-wrap">{v}</p></div>)}
      </div>
      <details><summary className="cursor-pointer">Job description</summary><p className="mt-3 whitespace-pre-wrap">{spec.description}</p></details>
      <p className="text-[var(--cl-muted)]">CareerLens measures preparation. Only a placement officer or administrator records company decisions.</p>
      {!personal && drive.active && <button className="account-link" onClick={()=>{
        if (window.confirm('Close this drive for all assigned students? This ends practice submissions.')) update({action:'close'})
      }}>Close drive</button>}
    </section>
    {personal ? <Journey drive={drive} update={update} onNavigate={onNavigate}/> : <>
      <h3 className={title}>Preparation · {drive.students.length} students</h3>
      <p>Scores run from oldest to newest. Résumé and interview metrics require progress sharing. Assessment limit · {spec.attempts}</p>
      {drive.students.map(s=><section key={s.member_id} className={panel}>
        <h4 className="font-semibold text-lg">{s.name}</h4>
        <Progress student={s}/><Decision student={s} update={update}/>
      </section>)}
    </>}
  </>
}

export default function CompanyDrives({ space, onNavigate }) {
  const base='/'+space.organization.id+'/campaigns'
  const personal=space.role==='candidate'
  const [list,setList]=useState(null)
  const [drive,setDrive]=useState(null)
  const [editor,setEditor]=useState(false)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  useEffect(()=>{
    let active=true
    request(base).then(rows=>{if(active)setList(rows)}).catch(err=>{if(active)setError(err.message)})
    return ()=>{active=false}
  },[base])

  async function run(operation) {
    if (busy) return
    setBusy(true)
    setMessage('')
    setError('')
    try { return await operation() }
    catch(err) {
      if ([403,404].includes(err.status)) {setDrive(null); setList(null)}
      setError(err.message)
    } finally { setBusy(false) }
  }
  async function open(id) {
    const data=await request(base+'/'+id)
    setDrive(data)
  }
  function save(data) {
    return run(async ()=>{
      const result=await request(base+(drive?'/'+drive.id:''),'POST',data)
      setMessage(drive?'Changes saved.':'Drive published.')
      setEditor(false)
      try {
        if (!drive || data.action==='close') setList(await request(base))
        await open(drive?.id || result.id)
      } catch (err) {
        setDrive(null)
        throw err
      }
    })
  }
  return <fieldset disabled={busy} className="space-y-5 min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className={title}>{personal?'Placement opportunities':'Company drives'}</h2>
      {editor || drive ? <button className="account-link" onClick={()=>{setEditor(false);setDrive(null);setError('');setMessage('')}}>All drives</button>
        : !personal && !!space.cohorts.length && list && <button className="account-action" onClick={()=>setEditor(true)}><Plus size={17}/>New company drive</button>}
    </div>
    {busy || (!list && !error) ? <p role="status">Loading drive information…</p> : message && <p role="status">{message}</p>}
    {editor ? <section className={panel}><DriveEditor cohorts={space.cohorts} analyze={files=>run(()=>request(base+'/analyze','POST',files))} publish={save}/></section>
      : drive ? <Drive drive={drive} personal={personal} update={save} onNavigate={onNavigate}/>
      : list && <div className="grid gap-4 lg:grid-cols-2">
        {!list.length && <p className={panel}>{personal?'No opportunities assigned to your cohort yet.':space.cohorts.length?'Publish your first company drive to track preparation.':'Ask an administrator to create a cohort first.'}</p>}
        {list.map(row=><button key={row.id} className={panel+' text-left cursor-pointer hover:border-current'} onClick={()=>run(()=>open(row.id))}>
          <span className="flex justify-between">{row.active?'Due '+date(row.deadline):'Closed'}<ArrowUpRight size={18}/></span>
          <strong className="block font-display text-2xl">{row.company}</strong>
          <span className="block">{row.roles.join(' · ')}</span>
        </button>)}
      </div>}
    {error && <p role="alert">{error} <button className="account-link" onClick={()=>run(async()=>setList(await request(base)))}>Refresh list</button></p>}
  </fieldset>
}
