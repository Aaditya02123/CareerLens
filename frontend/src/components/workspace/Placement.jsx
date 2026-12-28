import { useEffect, useState } from 'react'
import { Download, Upload, ArrowUpRight } from 'lucide-react'
import { organizationRequest as request } from '../../services/api/organizations'

const card = 'account-panel space-y-4 min-w-0'
const muted = 'text-sm text-[var(--cl-muted)]'

export default function Placement({ space, view, run }) {
  const id = space.organization.id
  const base = '/'+id
  if (view === 'invite') return <ImportStudents space={space} run={run}/>
  if (view === 'sharing') return <section className={card}>
    <h2 className="font-display text-2xl">Your progress at {space.organization.name}</h2>
    <p>Allow this institution’s administrators, placement officers and assigned mentors to see whether you analyzed a résumé, the number of interviews you answered, and skills and progress from your saved roadmaps. This includes past personal activity. Files and interview answers stay private.</p>
    <p className={muted}>Turning sharing off stops future access. Previously downloaded reports may still exist.</p>
    {Object.entries({share_progress:'Share personal progress', support_requested:'Request mentor support'}).map(([key,label]) =>
      <label key={key} className="privacy-choice"><input type="checkbox" checked={!!space[key]}
        onChange={e => run(id,base+'/progress-sharing','PATCH',{[key]:e.target.checked},'Preference updated.')}/>{label}</label>)}
  </section>
  return <Dashboard space={space} run={run}/>
}

function ImportStudents({space,run}) {
  const [preview,setPreview] = useState(null)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [result,setResult] = useState(null)
  const [page,setPage] = useState(0)
  const id = space.organization.id
  const path = '/'+id+'/student-import'
  async function read(file) {
    setError('')
    setPreview(null)
    setResult(null)
    setPage(0)
    if (!file) return
    setBusy(true)
    try {
      if (!/\.csv$/i.test(file.name) || file.size > 250000) throw new Error('Choose a CSV file up to 250 KB.')
      const csv_text = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
      setPreview({csv_text,...await request(path,'POST',{csv_text})})
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  async function confirm() {
    const {csv_text,confirmation} = preview
    const data = await run(id,path,'POST',{csv_text,confirmation},'Import confirmed.')
    if (data) { setPreview(null); setResult(data) }
  }
  const ready = preview?.rows.filter(r => r.status === 'Ready').length
  return <section className={card}>
    <h2 className="font-display text-2xl">Import students</h2>
    <p>Upload up to 500 students. Use an email column and optional name and cohort_id columns. Names are for review only. Students enroll when they accept.</p>
    <a className="account-link" download="students.csv" href="data:text/csv;charset=utf-8,name%2Cemail%2Ccohort_id%0A">Download CSV template</a>
    <details><summary className="cursor-pointer">Cohort IDs</summary>
      {space.cohorts.map(g => <p key={g.id}>#{g.id} · {g.name} · {g.batch} {g.branch}</p>)}
      {!space.cohorts.length && <p>No cohorts yet. Leave cohort_id blank.</p>}
    </details>
    <label className="file-control"><Upload size={16}/> {busy ? 'Checking file…' : 'Review CSV'}
      <input type="file" disabled={busy} accept=".csv" onChange={e => {read(e.target.files[0]); e.target.value=''}}/></label>
    {error && <p role="alert">{error}</p>}
    {preview && <>
      <p role="status">{ready} ready · {preview.rows.length-ready} skipped</p>
      <div className="divide-y divide-[var(--cl-border)]">{preview.rows.slice(page*10,page*10+10).map(r =>
        <div key={r.line} className="flex flex-wrap justify-between gap-2 py-3 text-sm break-all">
          <span>#{r.line} · {r.name} {r.email} {r.cohort_id && ' · Cohort #'+r.cohort_id}</span><strong>{r.status}</strong>
        </div>)}</div>
      <Pages page={page} total={preview.rows.length} change={setPage}/>
      <button disabled={!ready} className="account-action" onClick={confirm}>Confirm {ready} invitations</button>
    </>}
    {result && <p role="status">{result.invited} invitations created. {result.queued ? 'Email notifications queued.' : 'Available in account inboxes only.'}</p>}
  </section>
}

function Pages({page,total,change}) {
  if (total<=10) return null
  return <div className="flex flex-wrap items-center justify-between gap-3">
    <button className="file-control" disabled={!page} onClick={() => change(page-1)}>Previous</button>
    <span>{page+1} / {Math.ceil(total/10)}</span>
    <button className="file-control" disabled={(page+1)*10>=total} onClick={() => change(page+1)}>Next</button>
  </div>
}

function Summary({data}) {
  const c = data.counts
  const metrics = [
    ['Enrolled students',data.total],['Active drives',c.drives],['Support requested',c.support_requested],
    ['Assessments submitted',c.submitted+' / '+c.assigned],['Mentor reviews',c.reviewed+' / '+c.submitted],
    ['Résumé analyzed',c.analyzed+' / '+c.share_progress],['Interview participation',c.interviews+' / '+c.share_progress],
    ['Learning tasks complete',c.completed+' / '+c.activities],
  ]
  return <>
    <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">{metrics.map(([label,value]) =>
      <div key={label} className="rounded-2xl bg-[var(--cl-surface-soft)] p-4">
        <dt className={muted}>{label}</dt><dd className="font-display mt-2 text-3xl">{value}</dd>
      </div>)}</dl>
    <p className={muted}>Filtered results · {c.share_progress} students share personal activity. Résumé, interview and roadmap metrics include only these students. Drives remain active until removed.</p>
    <h3 className="font-semibold">Open skill gaps</h3>
    {!data.gaps.length && <p className={muted}>No open gaps in shared roadmaps.</p>}
    <div className="grid gap-3 sm:grid-cols-2">{data.gaps.map(([skill,n]) =>
      <div key={skill} className="break-words">{skill} · {n}
        <progress className="block h-2 w-full accent-[var(--cl-text)]" aria-label={skill} value={n} max={c.share_progress}/></div>)}</div>
  </>
}

function Profile({space,student,run}) {
  const [profile,setProfile] = useState(null)
  const [error,setError] = useState('')
  const path = '/'+space.organization.id+'/students/'+student
  useEffect(() => {
    let active=true
    request(path).then(r => { if(active) setProfile(r) }).catch(err => { if(active) setError(err.message) })
    return () => {active=false}
  },[path,space])
  if (error) return <p role="alert">{error}</p>
  if (!profile) return <p role="status">Loading profile…</p>
  const p=profile
  const group=space.cohorts.find(g => g.id===p.cohort_id)
  return <section className="space-y-4 rounded-2xl bg-[var(--cl-surface-soft)] p-5 break-words">
    <h3 className="font-display text-2xl">{p.name} · #{p.id}</h3>
    <p>{group ? [group.name,group.batch,group.branch,group.semester && 'Semester '+group.semester].filter(Boolean).join(' · ') : 'No cohort'}</p>
    {space.role !== 'mentor' && <form className="flex flex-wrap items-end gap-3" onSubmit={e => {
      e.preventDefault()
      run(space.organization.id,path+'/mentor','PUT',{mentor_id:Number(new FormData(e.currentTarget).get('mentor')) || null},'Mentor updated.')
    }}>
      <label>Primary mentor<select name="mentor" defaultValue={p.mentor_id || ''}>
        <option value="">Unassigned</option>
        {space.members.filter(m => m.role==='mentor').map(m => <option key={m.id} value={m.id}>{m.name} · #{m.id}</option>)}
      </select></label>
      <button className="account-action">Update mentor</button>
    </form>}
    <h4 className="font-semibold">Assessment results</h4>
    {!p.assessments.length && <p>No assigned assessments.</p>}
    {p.assessments.map(a => <article key={a.id}><strong>{a.prompt}</strong>
      <p>{a.feedback || (a.submitted ? 'Awaiting feedback' : 'Awaiting submission')}</p></article>)}
    <h4 className="font-semibold">Learning activity</h4>
    {!p.share_progress ? <p>Personal activity is private.</p> : <>
      <p>{p.analyzed ? 'Résumé analyzed' : 'No analysis'} · {p.interviews} interviews with answers · {p.completed}/{p.activities} tasks complete</p>
      {p.learning.map((l,i) => <p key={i}>{l.skill} · {l.progress.replaceAll('_',' ')} · {l.gap}</p>)}
    </>}
  </section>
}

function Dashboard({space,run}) {
  const [filters,setFilters]=useState('')
  const [page,setPage]=useState(0)
  const [student,setStudent]=useState(null)
  const [data,setData]=useState(null)
  const [error,setError]=useState('')
  const [downloadError,setDownloadError]=useState('')
  const base='/'+space.organization.id+'/students'
  const query=filters+'&page='+(page+1)+'&size=10'
  useEffect(() => {
    let active=true
    request(base+'?'+query).then(r => {if(active) setData({r,query,space})})
      .catch(err => {if(active) setError(err.message)})
    return () => {active=false}
  },[base,query,space])
  const current=data?.query===query && space===data?.space ? data.r : null
  function change(next) { setPage(next);setStudent(null);setError('');setDownloadError('') }
  async function download() {
    setDownloadError('')
    try {
      const url=URL.createObjectURL(await request(base+'.csv?'+filters))
      const link=document.createElement('a')
      link.href=url
      link.download='student-progress.csv'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url),1000)
    } catch(err) {setDownloadError(err.message)}
  }
  return <section className={card}>
    <h2 className="font-display text-3xl">{space.role==='mentor' ? 'Assigned students' : 'Placement readiness'}</h2>
    <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={e=>{
      e.preventDefault()
      setFilters(new URLSearchParams([...new FormData(e.currentTarget)].filter(([,v])=>v)).toString())
      change(0)
    }}>
      <label>Student<input name="search" placeholder="Name or member ID" maxLength={120}/></label>
      {[['department_id','Departments',space.departments],['cohort_id','Cohorts',space.cohorts],
        ...['batch','semester','branch'].map(key=>[key,key,[...new Set(space.cohorts.map(c=>c[key]).filter(Boolean))].map(name=>({id:name,name}))])
      ].map(([key,label,items])=><label className="capitalize" key={key}>{label}<select name={key}>
        <option value="">All</option>{items.map(i=><option key={i.id} value={i.id}>{i.name}{typeof i.id==='number' && ' #'+i.id}</option>)}</select></label>)}
      <label>Sort by<select name="sort"><option value="name">Name</option><option value="progress">Learning progress</option>
        <option value="submitted">Submissions</option><option value="interviews">Interviews</option></select></label>
      <label>Order<select name="desc"><option value="false">Ascending</option><option value="true">Descending</option></select></label>
      <label className="privacy-choice self-center"><input type="checkbox" name="support" value="true"/>Support requested</label>
      <button className="account-action">Apply filters</button>
    </form>
    {error ? <p role="alert">{error} Use Refresh to retry.</p> : !current ? <p role="status">Loading progress…</p> : <>
      <Summary data={current}/>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">Students · {current.total}</h3>
        <button className="file-control" onClick={download}><Download size={16}/> Export filtered CSV</button>
      </div>
      {downloadError && <p role="alert">{downloadError}</p>}
      {!current.rows.length && <p>No students match this selection.</p>}
      {current.rows.map(r=><div key={r.id} className="border-t border-[var(--cl-border)] py-2">
        <button aria-expanded={student===r.id} className="flex w-full flex-wrap items-center justify-between gap-3 py-2 text-left"
          onClick={()=>setStudent(student===r.id ? null : r.id)}>
          <strong className="break-all">{r.name} · #{r.id}{r.support_requested && ' · Support requested'}</strong>
          <span className={muted}>{r.submitted}/{r.assigned} submitted · {r.progress==null ? 'No shared tasks' : r.progress+'% learned'}</span>
          <ArrowUpRight size={17}/>
        </button>
        {student===r.id && <Profile space={space} student={student} run={run}/>}
      </div>)}
      <Pages page={page} total={current.total} change={change}/>
    </>}
  </section>
}
