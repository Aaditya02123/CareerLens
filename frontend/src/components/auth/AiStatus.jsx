import { useState } from 'react'
import { Activity, RefreshCw } from 'lucide-react'
import { readAiStatus } from '../../services/api/personal'

const tasks = {
  roles: 'Role suggestions', job_fit: 'Job explanations', skill_proof: 'Skill evidence',
  roadmap: 'Roadmap practice', questions: 'Interview questions', project_defence: 'Project defence',
  follow_up: 'Follow-up questions', evaluation: 'Answer evaluation', exemplar: 'Example answers',
  legacy_evaluation: 'Classic interview evaluation',
}
const names = {
  openai_compatible: 'OpenAI compatible', secondary: 'Secondary endpoint',
  ollama: 'Ollama', gemini: 'Gemini', groq: 'Groq',
}

export default function AiStatus() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)

  async function refresh() {
    setLoading(true)
    setError(false)
    try { setData(await readAiStatus()) }
    catch { setError(true) }
    finally { setLoading(false) }
  }

  return <details className="account-panel" onToggle={event => {
    if (event.currentTarget.open && !data && !loading) refresh()
  }}>
    <summary className="cursor-pointer font-medium">
      <Activity className="mr-2 inline" size={18}/> AI service status
    </summary>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <p className="max-w-xl text-sm text-[var(--cl-muted)]">
        Recent results on this server, in fallback order. Untested means no requests have run yet.
        External processing still requires your permission.
      </p>
      <button type="button" disabled={loading} onClick={refresh} className="file-control">
        <RefreshCw size={15}/>{loading ? 'Checking...' : 'Refresh'}
      </button>
    </div>
    {error ? <p role="alert">Could not load AI status. Try again.</p> :
      data && <dl className="mt-4 grid gap-3 md:grid-cols-2">
        {Object.entries(tasks).map(([key, label]) => <div key={key}
          className="rounded-2xl bg-[var(--cl-surface-soft)] p-4">
          <dt className="font-medium">{label}</dt>
          {!data[key]?.providers?.length && <dd className="mt-2 text-sm">No provider configured</dd>}
          {data[key]?.providers?.map(item => <dd key={item.provider} className="mt-2 flex flex-wrap justify-between gap-2 text-sm">
            <span>{names[item.provider] || item.provider}</span>
            <span className="text-[var(--cl-muted)]">
              {item.status === 'cooldown' ? 'Retry in ' + item.retry_after + 's' : item.status}
              {item.latency_ms != null && ' / ' + item.latency_ms + ' ms'}
            </span>
          </dd>)}
        </div>)}
      </dl>}
  </details>
}
