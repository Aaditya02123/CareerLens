import { useState } from 'react'
import { FileUp, Plus } from 'lucide-react'

const fields = [['description','Job description'], ['eligibility','Eligibility'], ['framework','Company assessment framework']]
const lists = [['roles','Roles'], ['skills','Required skills'], ['topics','Preparation topics']]
const grid = 'grid gap-4 md:grid-cols-2'
const heading = 'font-display text-2xl'

function Attachment({ name, label }) {
  const [file, setFile] = useState('')
  return <label className="file-control relative overflow-hidden">
    <FileUp size={16}/>{label}{file && ' · '+file}
    <input type="file" name={name} accept=".txt,.pdf,.docx" onChange={e=>setFile(e.target.files[0]?.name || '')}/>
  </label>
}

export default function DriveEditor({ cohorts, analyze, publish }) {
  const [draft, setDraft] = useState(null)
  const [count,setCount] = useState(1)
  const [selected,setSelected] = useState([])
  const [error,setError] = useState('')
  if (!draft) return <form className="space-y-5" onSubmit={async e=>{
    e.preventDefault()
    const files = new FormData(e.currentTarget)
    for (const [key,value] of [...files]) if (value instanceof File && !value.name) files.delete(key)
    const result = await analyze(files)
    if (result) setDraft(result)
  }}>
    <h3 className={heading}>Start with the announcement</h3>
    <label>Paste the job description or attach it below<textarea name="text" maxLength={30000}/></label>
    <div className="flex flex-wrap gap-2">
      <Attachment name="jd" label="Job description"/>
      <Attachment name="eligibility" label="Eligibility"/>
      <Attachment name="framework" label="Assessment framework"/>
    </div>
    <p>PDF, DOCX or TXT · 800 KB per file. Review the extracted text before publishing. Only approved details are saved.</p>
    <button className="account-action">Analyze requirements</button>
  </form>

  function submit(e) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const read = k=>form.get(k).trim()
    const requirements = Object.fromEntries(fields.map(([k])=>[k,read(k)]))
    for (const [key,label] of lists) {
      const values = read(key).split(/\r?\n/).map(v=>v.trim()).filter(Boolean)
      if (!values.length || values.length > (key==='roles'?10:60) || values.some(v=>v.length>130)
        || new Set(values.map(s=>s.toLowerCase())).size !== values.length)
        return setError('Check '+label+'. Use distinct entries of up to 130 characters each.')
      requirements[key]=values
    }
    const questions = Array.from({length:count},(_,i)=>({
      prompt: read('q'+i), options:[0,1,2,3].map(j=>read(i+'-'+j)), correct:Number(read('key'+i)),
    }))
    if (questions.some(q=>!q.prompt || q.options.includes('') || new Set(q.options).size!==4))
      return setError('Each question needs four distinct choices.')
    if (!selected.length) return setError('Choose at least one eligible cohort.')
    setError('')
    publish({...requirements, company:read('company'), deadline:Date.parse(read('deadline'))/1000,
      attempts:Number(read('attempts')), cohort_ids:selected, questions, approved:true})
  }

  return <form className="space-y-5" onSubmit={submit}>
    <h3 className={heading}>Review requirements</h3>
    <div className={grid}>
      <label>Company<input required name="company" maxLength={130}/></label>
      <label>Preparation deadline · local time<input required type="datetime-local" name="deadline"/></label>
    </div>
    {fields.map(([key,label])=><label key={key}>{label}<textarea required maxLength={30000} name={key} defaultValue={draft[key]}/></label>)}
    <p>One entry per line. Include up to 10 roles, 60 skills and 60 topics. All roles share this preparation plan.</p>
    <div className="grid gap-3 lg:grid-cols-3">{lists.map(([key,label])=>
      <label key={key}>{label}<textarea required name={key} defaultValue={draft[key].join('\n')}/></label>)}</div>
    <h3 className={heading}>Eligible cohorts · {selected.length} selected</h3>
    <div className="flex flex-wrap gap-3">{[...new Set(cohorts.map(c=>c.batch).filter(Boolean))].map(batch=>
      <button type="button" key={batch} className="account-link" onClick={()=>setSelected([...new Set([...selected,...cohorts.filter(c=>c.batch===batch).map(c=>c.id)])])}>Add batch {batch}</button>)}</div>
    <div className={grid}>{cohorts.map(c=><label key={c.id} className="privacy-choice">
      <input type="checkbox" checked={selected.includes(c.id)} onChange={e=>setSelected(e.target.checked?[...selected,c.id]:selected.filter(id=>id!==c.id))}/>
      {[c.name,c.batch,c.branch].filter(Boolean).join(' · ')}</label>)}</div>
    <h3 className={heading}>Practice assessment template</h3>
    <label>Allowed assessment attempts<input required type="number" name="attempts" min="1" max="20" defaultValue="2"/></label>
    {Array.from({length:count},(_,i)=><div key={i} className="rounded-2xl p-4 bg-[var(--cl-surface-soft)] space-y-3">
      <label>Question {i+1}<input required name={'q'+i} maxLength={1000}/></label>
      <div className={grid}>{[0,1,2,3].map(j=><label key={j}>Choice {j+1}<input required name={i+'-'+j} maxLength={130}/></label>)}</div>
      <label>Correct choice<select name={'key'+i}>{[0,1,2,3].map(j=><option value={j} key={j}>{j+1}</option>)}</select></label>
    </div>)}
    <div className="flex gap-4">
      {count<30 && <button type="button" className="flex items-center gap-1" onClick={()=>setCount(count+1)}><Plus size={16}/>Add question</button>}
      {count>1 && <button type="button" className="account-link" onClick={()=>setCount(count-1)}>Remove last question</button>}
    </div>
    <label className="privacy-choice"><input required type="checkbox"/>I reviewed the requirements, answer key and eligibility of the selected cohorts.</label>
    {error && <p role="alert">{error}</p>}
    <button className="account-action">Publish drive</button>
  </form>
}
