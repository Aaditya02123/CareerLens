import { lazy, Suspense, useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, Code2, Play, Plus, Send, ShieldCheck } from 'lucide-react'
import { codingRequest } from '../../services/api/organizations'
import { fetchUserResumes } from '../../services/api/resumes'
import QuestionForm from './QuestionForm'
import './coding.css'

const CodeEditor = lazy(() => import('./CodeEditor'))
const names = { python: 'Python', 'c++': 'C++', java: 'Java', javascript: 'JavaScript' }

export default function Coding({ scope, space }) {
  const [bank, setBank] = useState()
  const [key, select] = useState(null)
  const [draft, edit] = useState(false)
  const [busy, setBusy] = useState('')
  const [notice, say] = useState('')
  const [error, fail] = useState('')
  const [retry, refresh] = useState(0)
  const [buffers, setBuffers] = useState({})
  useEffect(() => {
    let active = true
    codingRequest(scope).then(data => { if (active) setBank(data) })
      .catch(err => { if (active) fail(err.message) })
    return () => { active = false }
  }, [scope, retry])

  async function action(path, body, label, done, reload = true) {
    if (busy) return
    setBusy(label)
    say('')
    fail('')
    try {
      const result = await codingRequest(scope, path, body)
      done(result)
      if (reload) setBank(await codingRequest(scope))
    } catch (err) { fail(err.message) }
    finally { setBusy('') }
  }
  function navigate(id, editing = false) {
    edit(editing)
    select(id)
    fail('')
    say('')
  }
  const q = bank?.questions.find(item => item.id === key)
  const manager = bank?.staff && (space || window.location.pathname === '/platform')
  const offline = bank && !Object.keys(bank.runtimes).length
  return <section className="lab">
    <div className="lab-row">
      <div><small>PROGRAMMING · {scope ? 'INSTITUTION' : 'PERSONAL PRACTICE'}</small>
        <h2 className="font-display">{manager ? 'Question bank' : 'Coding assessments'}</h2></div>
      {(draft || q) ? <button disabled={!!busy} onClick={() => navigate(null)}>All problems</button>
        : manager && <button className="primary" onClick={() => navigate(null, true)}><Plus size={16}/>New question</button>}
    </div>
    {offline && <p className="lab-note"><ShieldCheck size={18}/>Execution is disabled until an isolated runtime is verified.
      {manager && ' You can still create and review drafts.'}</p>}
    {error && <p role="alert">{error} {!bank && <button onClick={() => { fail(''); refresh(retry+1) }}>Retry</button>}</p>}
    {busy && <p role="status">{busy}…</p>}
    {notice && <p role="status">{notice}</p>}
    {!bank && !error && <p role="status">Loading questions…</p>}
    {bank && <fieldset disabled={!!busy}>
      {draft && manager ? <QuestionForm original={q} names={names}
        save={data => action('', data, 'Saving version', result => navigate(result.id))}/> :
        !q ? <div className="lab-list">
          {!bank.questions.length && <div className="lab-card"><Code2/><h3>{manager ? 'Create your first question' :
            scope ? 'No assessments assigned' : 'No practice problems published'}</h3>
            <p>{manager ? 'Add examples, hidden tests and a reference for each supported language.' :
              'Institutional assignments appear in the matching institution workspace.'}</p></div>}
          {bank.questions.map(item => <button key={item.id} onClick={() => navigate(item.id)}>
            <span><small>{item.difficulty} · v{item.revision} · {item.skills.join(' / ')}</small>
              <strong>{item.title}</strong></span>
            <span>{manager ? item.published ? 'Published' : 'Draft' : item.result ? item.result.score + '/100' : 'Solve'}</span>
            <ArrowRight size={18}/></button>)}
        </div> :
        <div key={q.id} className="lab-grid">
          <Statement q={q}/>
          {manager ? <Review {...{q, space, action, say, bank}} revise={() => edit(true)}/> :
            <Solve {...{q, action, busy}} buffers={buffers[q.id] || {}}
              update={values => setBuffers(old => ({...old, [q.id]:values}))}/>}
        </div>}
    </fieldset>}
  </section>
}

function Statement({ q }) {
  return <article className="lab-card">
    <small>{q.difficulty} · VERSION {q.revision}</small>
    <h3>{q.title}</h3><p>{q.description}</p>
    <div className="lab-row">{q.skills.map((s,i) => <span key={i} className="lab-pill">{s}</span>)}</div>
    {['input_format','output_format','constraints'].map(k => <div key={k}>
      <strong className="capitalize">{k.replace('_',' ')}</strong><p>{q[k]}</p></div>)}
    <strong>Sample cases</strong>
    <Cases rows={q.samples}/>
    <p>{q.hidden_count} hidden tests · {q.scoring === 'weighted'
      ? 'Points earned divided by all points, scaled to 100. Hidden tests carry ' + q.hidden_points + ' points.'
      : 'All tests must pass for 100 points. Otherwise the score is zero.'}</p>
    <small>Trailing whitespace is ignored. Time limit 3 s per case · 256 MiB</small>
  </article>
}

function Cases({ rows }) {
  return rows.map((row,i) => <div key={i} className="lab-case">
    <small>#{i+1} · INPUT</small><pre>{row.stdin || '(empty)'}</pre>
    <small>EXPECTED OUTPUT · {row.points} PT</small><pre>{row.expected || '(empty)'}</pre>
  </div>)
}

function Review({ q, space, bank, action, say, revise }) {
  const [target, setTarget] = useState('')
  const latest = !bank.questions.some(other => other.family === q.family && other.revision > q.revision)
  const candidates = space?.members?.filter(m => m.role === 'candidate') || []
  return <div className="lab-card">
    <h3>Review · v{q.revision}</h3>
    <details><summary>Hidden tests ({q.hidden_count})</summary><Cases rows={q.hidden}/></details>
    {q.languages.map(lang => <div key={lang}>
      <details><summary>{names[lang]} reference · {q.enabled.includes(lang) ? 'Verified ' + q.verified[lang] : 'Unverified'}</summary>
        <pre>{q.solutions[lang]}</pre></details>
      {!q.published && <button disabled={!bank.runtimes[lang]} onClick={() =>
        action('/'+q.id+'/verify/'+lang, {}, 'Checking reference', r =>
          say(names[lang] + ' passed ' + r.passed_tests + ' of ' + r.total_tests + ' tests.'))}>
        Verify {names[lang]}</button>}
    </div>)}
    <div className="lab-row">
      {!q.published && <button className="primary" disabled={q.enabled.length !== q.languages.length}
        onClick={() => action('/'+q.id+'/publish', {}, 'Publishing', () => say('Question published.'))}>
        <CheckCircle2 size={16}/>Approve and publish</button>}
      {latest && <button onClick={revise}>Create revision</button>}
    </div>
    {q.published && space && <>
      <label>Assign to<select value={target} onChange={e => setTarget(e.target.value)}>
        <option value="">Choose a cohort or candidate</option>
        {space.cohorts.map(c => <option key={c.id} value={'cohort_id:'+c.id}>Cohort · {c.name} #{c.id}</option>)}
        {candidates.map(c => <option key={c.id} value={'member_id:'+c.id}>{c.name} #{c.id}</option>)}
      </select></label>
      <button className="primary" disabled={!target || !q.enabled.length} onClick={() => {
        const [field,id] = target.split(':')
        action('/'+q.id+'/assign', {[field]:Number(id)}, 'Assigning', r => say(r.added+' new assignments saved.'))
      }}>Assign assessment</button>
      <h3>Results · {q.assignments.length} assigned</h3>
      {q.assignments.map(a => <p key={a.member_id}>{candidates.find(m => m.id === a.member_id)?.name} #{a.member_id}
        {' · '}{a.score === null ? 'Pending' : a.score+'/100'}</p>)}
    </>}
  </div>
}

function Solve({ q, action, buffers, update, busy }) {
  const [lang, setLang] = useState(q.result?.language || q.enabled[0] || q.languages[0])
  const [preview, setPreview] = useState(null)
  const [confirm, setConfirm] = useState(false)
  const final = q.result
  const source = final?.source_code ?? buffers[lang] ?? ''
  const result = final || preview
  const disabled = !q.enabled.includes(lang) || !source.trim() || source.length > 32000
  function send(mode) {
    action('/'+q.id+'/attempt', {action:mode, source_code:source, language:lang},
      mode === 'run' ? 'Running samples' : 'Judging final submission', data => {
        setPreview(data)
        setConfirm(false)
      }, mode === 'submit')
  }
  return <div className="lab-card">
    <div className="lab-row"><Code2 size={21}/><label>Language
      <select disabled={!!final} value={lang} onChange={e => { setLang(e.target.value); setPreview(null); setConfirm(false) }}>
        {q.languages.map(l => <option key={l} value={l}>{names[l]} {q.enabled.includes(l) ? q.verified[l] : '(offline)'}</option>)}
      </select></label></div>
    {lang === 'java' && <p>Use a public class named Main.</p>}
    <Suspense fallback={<p role="status">Loading editor…</p>}>
      <CodeEditor key={lang} language={lang} value={source} readOnly={!!final || !!busy}
        onChange={value => { update({...buffers,[lang]:value}); setPreview(null); setConfirm(false) }}/>
    </Suspense>
    {!final && <><p>One final submission per version. Drafts stay in this workspace until you leave.</p>
      <div className="lab-row">
        <button disabled={disabled} onClick={() => send('run')}><Play size={15}/>Run samples</button>
        <button className="primary" disabled={disabled} onClick={() => confirm ? send('submit') : setConfirm(true)}>
          <Send size={15}/>{confirm ? 'Confirm final submission' : 'Submit solution'}</button>
        {confirm && <button onClick={() => setConfirm(false)}>Cancel</button>}
      </div></>}
    {result && <section aria-live="polite">
      <h3>{final ? 'Correctness · '+final.score+'/100' : 'Sample results'}</h3>
      <p>{result.passed_tests} / {result.total_tests} tests passed · {result.runtime_ms} ms total</p>
      {result.samples.map((r,i) => <details key={i} open={r.verdict !== 'Passed'}>
        <summary>Sample {i+1} · {r.verdict} · {r.runtime_ms} ms</summary>
        <pre>{r.stdout || '(no output)'}</pre>{r.stderr && <pre>{r.stderr}</pre>}
      </details>)}
    </section>}
    {final && <Defend q={q} action={action}/>}
  </div>
}

function Defend({ q, action }) {
  const [resumes, setResumes] = useState([])
  const [error, fail] = useState('')
  const [resume, setResume] = useState('')
  useEffect(() => {
    if (!q.interview_id) fetchUserResumes().then(setResumes).catch(err => fail(err.message))
  }, [q.interview_id])
  const link = id => '/interviews?codingSession='+id
  if (q.interview_id) return <a className="account-link" href={link(q.interview_id)}>Open solution interview →</a>
  return <><h3>Explain your solution</h3>
    <p>Your AI interview uses your code and test counts. Your correctness score stays separate. Hosted AI requires permission in Files & privacy.</p>
    {error && <p role="alert">{error}</p>}
    {resumes.length ? <label>Personal interview record<select value={resume} onChange={e => setResume(e.target.value)}>
      <option value="">Choose an analyzed résumé</option>
      {resumes.map(r => <option key={r.id} value={r.id}>{r.original_filename}</option>)}
    </select></label> : <a className="account-link" href="/resume">Review your résumés</a>}
    <button className="primary" disabled={!resume} onClick={() => action('/'+q.id+'/interview',
      {resume_id:Number(resume)}, 'Generating interview', r => window.location.assign(link(r.id)), false)}>
      Start solution interview <ArrowRight size={15}/></button>
  </>
}
