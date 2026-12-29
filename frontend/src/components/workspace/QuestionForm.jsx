import { lazy, Suspense, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'

const CodeEditor = lazy(() => import('./CodeEditor'))
const empty = () => ({stdin:'', expected:'', points:1})

function Tests({ label, rows, change, max }) {
  return <fieldset className="lab-card">
    <legend>{label}</legend>
    {rows.map((row,i) => {
      const set = values => change(rows.map((existing,j) => j===i ? {...row,...values} : existing))
      return <div className="lab-case" key={i}>
        <div className="lab-row"><strong>Case {i+1}</strong>
          <label>Points<input type="number" min="1" max="100" required value={row.points}
            onChange={e => set({points:e.target.value})}/></label>
          <button type="button" disabled={rows.length === 1} aria-label={'Remove '+label+' '+(i+1)}
            onClick={() => change(rows.filter((_,j) => j!==i))}><Trash2 size={14}/></button></div>
        <label>Input<textarea maxLength={4096} value={row.stdin} onChange={e => set({stdin:e.target.value})}/></label>
        <label>Expected output<textarea maxLength={4096} value={row.expected} onChange={e => set({expected:e.target.value})}/></label>
      </div>
    })}
    <button type="button" disabled={rows.length >= max} onClick={() => change([...rows,empty()])}><Plus size={15}/>Add case</button>
  </fieldset>
}

export default function QuestionForm({ original, names, save }) {
  const [samples, setSamples] = useState(original?.samples || [empty()])
  const [hidden, setHidden] = useState(original?.hidden || [empty()])
  const [code, setCode] = useState(original?.solutions || {})
  const [languages, setLanguages] = useState(Object.keys(original?.solutions || {python:''}))
  const [error, fail] = useState('')
  function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const values = Object.fromEntries(form)
    const skills = values.skills.split(',').map(s => s.trim()).filter(Boolean)
    if (!skills.length || skills.length > 10 || skills.some(s => s.length > 100)) return fail('Enter one to ten skills.')
    const inputs = [...samples,...hidden].map(c => c.stdin.trimEnd())
    if (new Set(inputs).size !== inputs.length) return fail('Each sample and hidden input must be unique.')
    const solutions = {}
    for (const lang of languages) {
      if (!code[lang]?.trim() || code[lang].length > 32000) return fail('Enter a reference of up to 32,000 characters for '+names[lang]+'.')
      solutions[lang] = code[lang]
    }
    const cases = rows => rows.map(c => ({...c,points:Number(c.points)}))
    fail('')
    save({...values, previous:original?.id, skills, samples:cases(samples), hidden:cases(hidden), solutions})
  }
  return <form className="lab-grid" onSubmit={submit}>
    <div className="lab-card">
      <h3>{original ? 'New revision' : 'Problem statement'}</h3>
      <label>Title<input name="title" required maxLength={100} defaultValue={original?.title}/></label>
      {['description','input_format','output_format','constraints'].map(key =>
        <label key={key} className="capitalize">{key.replace('_',' ')}
          <textarea name={key} required maxLength={6000} rows={key==='description'?5:2} defaultValue={original?.[key]}/>
        </label>)}
      <label>Skills, separated by commas<input name="skills" defaultValue={original?.skills.join(', ')} required/></label>
      <label>Difficulty<select name="difficulty" defaultValue={original?.difficulty}>
        <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
      </select></label>
      <label>Scoring<select name="scoring" defaultValue={original?.scoring}>
        <option value="weighted">Weighted percentage of all tests</option>
        <option value="all_or_nothing">All tests required</option>
      </select></label>
      <h3>Reference solutions</h3>
      <p>Provide one working program per language. Each must pass all tests before publication.</p>
      {Object.entries(names).map(([key,name]) => <div key={key}>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={languages.includes(key)}
            onChange={e => setLanguages(e.target.checked ? [...languages,key] : languages.filter(l => l!==key))}/>{name}
        </label>
        {languages.includes(key) && <Suspense fallback={<p>Loading editor...</p>}>
          <CodeEditor language={key} label={name+' reference'} value={code[key] || ''}
            onChange={text => setCode(previous => ({...previous,[key]:text}))}/>
        </Suspense>}
      </div>)}
    </div>
    <div className="space-y-5">
      <Tests label="Sample tests" max={4} rows={samples} change={setSamples}/>
      <Tests label="Hidden tests" max={6} rows={hidden} change={setHidden}/>
      <p>Save a fixed version for review. Changes create another revision and leave existing assignments intact.</p>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={!languages.length}>Save draft for review</button>
    </div>
  </form>
}
