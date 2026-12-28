import { useEffect, useState } from 'react'
import { Activity, Download, X } from 'lucide-react'
import { recentTasks, readTask, cancelTask } from '../../services/api/tasks'

const labels = {
  interview: 'Interview preparation', github: 'Repository review', analysis: 'Résumé analysis',
  discovery: 'Job discovery', roadmap: 'Job roadmap', assessment: 'Answer evaluation', report: 'Report', scorecard: 'Interview report',
}

export default function TaskActivity() {
  const [items, setItems] = useState([])
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const active = items.filter(item => !item.finished)

  useEffect(() => {
    let live = true
    let timer
    let version = 0
    async function refresh() {
      const start = version
      try {
        const data = await recentTasks()
        if (live && version === start) {
          setItems(data)
          setError('')
        }
      } catch {
        if (live) setError('Could not refresh tasks.')
      }
      if (live) timer = setTimeout(refresh, open ? 5000 : 20000)
    }
    function update({ detail }) {
      version++
      setItems(previous => [detail, ...previous.filter(t => t.id !== detail.id)].slice(0, 50))
    }
    window.addEventListener('careerlens-task', update)
    refresh()
    return () => {
      live = false
      clearTimeout(timer)
      window.removeEventListener('careerlens-task', update)
    }
  }, [open])

  async function action(item) {
    setError('')
    try {
      if (!item.finished) {
        const cancelled = await cancelTask(item.id)
        window.dispatchEvent(new CustomEvent('careerlens-task', { detail: cancelled }))
        return
      }
      const { result } = await readTask(item.id)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }))
      link.download = item.kind + '-' + item.id + '.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    } catch (err) { setError(err.message) }
  }

  if (!items.length && !error && !open) return null
  return <aside className="fixed bottom-5 left-5 z-[100] max-w-[calc(100vw-2.5rem)] text-sm text-[var(--cl-text)]">
    {open && <div className="mb-2 w-96 max-w-full rounded-3xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 shadow-xl">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Recent tasks</h2>
        <button aria-label="Close tasks" onClick={() => setOpen(false)}><X size={18}/></button>
      </div>
      {error && <p role="alert">{error}</p>}
      <ul className="max-h-[48vh] overflow-auto">
        {items.map(item => <li key={item.id} className="flex items-center justify-between gap-3 border-b border-[var(--cl-border)] py-3">
          <div><strong>{labels[item.kind]}</strong>
            <p className="text-xs text-[var(--cl-muted)]">{item.state} · {item.id.slice(0, 8)}
              {item.state === 'queued' && item.due > item.created && ' · ' + new Date(item.due * 1000).toLocaleString()}
            </p>
            {item.error && <p className="text-xs">{item.error}</p>}
          </div>
          {['queued', 'retrying', 'completed'].includes(item.state) &&
            <button className="file-control" onClick={() => action(item)}>
              {item.finished ? <><Download size={14}/> JSON</> : 'Cancel'}
            </button>}
        </li>)}
      </ul>
    </div>}
    <button className="cv6-btn cv6-btn--dark gap-2 px-4 py-2 shadow-lg" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Activity size={16}/> <span role="status">{active.length ? labels[active[0].kind] + ' · ' + active[0].state : 'Tasks'}</span>
    </button>
  </aside>
}
