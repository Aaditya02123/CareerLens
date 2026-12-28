import UsagePanel from './UsagePanel'
import AiStatus from './AiStatus'
import { useEffect, useState } from 'react'
import { Download, FileText, ShieldCheck, Upload, Trash2 } from 'lucide-react'
import { downloadPersonal, listDocuments, readPrivacy, removeDocument, replaceDocument, savePrivacy } from '../../services/api/personal'

const permissions = [
  ['external_ai', 'External AI analysis', 'Allow configured AI providers to process your resume, skills and answers. Local analysis stays available.'],
  ['repository_ai', 'Repository and interview context', 'Allow code and private repository excerpts in external prompts. Mixed interview and roadmap requests require both AI permissions.'],
  ['audio', 'Voice transcription', 'Allow browser speech services and configured Deepgram transcription. CareerLens stores answers and word timings, not audio files.'],
]

export default function PersonalData() {
  const [policy, setPolicy] = useState(null)
  const [files, setFiles] = useState([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    Promise.all([readPrivacy(), listDocuments()]).then(([choices, docs]) => {
      if (active) { setPolicy(choices); setFiles(docs) }
    }).catch(() => { if (active) setError('Could not load your data.') })
    return () => { active = false }
  }, [attempt])

  async function perform(action, success, reload = false) {
    if (busy) return
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await action()
      setRemoving(null)
      setMessage(success)
      if (reload) setFiles(await listDocuments())
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  if (!policy) return error
    ? <button className="account-link" onClick={() => { setError(''); setAttempt(n => n + 1) }}>{error} Retry</button>
    : <p role="status">Loading privacy settings...</p>

  function save(event) {
    event.preventDefault()
    const { external_ai, repository_ai, audio, retention_days } = policy
    perform(async () => {
      setPolicy(await savePrivacy({ external_ai, repository_ai, audio, retention_days }))
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel('careerlens-privacy')
        channel.postMessage('refresh')
        channel.close()
      }
    }, 'Privacy preferences saved.')
  }

  return <div className="space-y-4">
    {error && <p role="alert" className="text-[var(--cl-danger)]">{error}</p>}
    {message && <p role="status">{message}</p>}
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <section className="account-panel min-w-0 space-y-5">
        <h3 className="flex items-center gap-3 text-xl font-medium"><FileText size={20}/> Resume versions</h3>
        <p className="text-sm text-[var(--cl-muted)]">Replace a resume to use the new version for future practice. Older versions keep their interview history.</p>
        {!files.length && <p>No resumes yet. Upload a PDF or DOCX in Resume.</p>}
        {files.map(file => <div key={file.id} className="space-y-3 border-t border-[var(--cl-border)] pt-4">
          <div>
            <p className="break-all font-medium">{file.filename}</p>
            <p className="mt-1 text-xs text-[var(--cl-muted)]">Version {file.version} &middot; {file.current ? 'Current' : 'Archived'} &middot; {new Date(file.created).toLocaleDateString()} &middot; {file.storage}</p>
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            <button className="file-control" disabled={busy} onClick={() => perform(() => downloadPersonal(file), 'Download started.')}><Download size={15}/> Download</button>
            {file.current && <label className="file-control relative">
              <Upload size={15}/> Replace
              <input type="file" accept=".pdf,.docx" disabled={busy} aria-label={'Replace ' + file.filename}
                onChange={event => {
                  const next = event.target.files[0]
                  event.target.value = ''
                  if (next) perform(() => replaceDocument(file.id, next), 'New version uploaded.', true)
                }}/>
            </label>}
            <button className="file-control text-[var(--cl-danger)]" disabled={busy} onClick={() => setRemoving(file.id)}><Trash2 size={15}/> Delete</button>
          </div>
          {removing === file.id && <div className="space-y-3 rounded-xl bg-[var(--cl-surface-soft)] p-4">
            <p>Delete this version and its analysis, roadmaps and interview history permanently? The most recent remaining version becomes current.</p>
            <div className="flex gap-4">
              <button disabled={busy} className="account-link" onClick={() => setRemoving(null)}>Cancel</button>
              <button disabled={busy} className="account-link text-[var(--cl-danger)]" onClick={() => perform(() => removeDocument(file.id), 'Version removed from your account.', true)}>Delete permanently</button>
            </div>
          </div>}
        </div>)}
        <div className="space-y-3 border-t border-[var(--cl-border)] pt-5">
          <h3 className="text-lg font-medium">Your personal data</h3>
          <p className="text-sm text-[var(--cl-muted)]">Export profile, activity and saved records as JSON. Download original files separately above. Account deletion is under Security.</p>
          <button disabled={busy} className="account-action w-full" onClick={() => perform(() => downloadPersonal(), 'Export started.')}><Download size={17}/> Download my data</button>
        </div>
      </section>
      <form className="account-panel space-y-5" onSubmit={save}>
        <h3 className="flex items-center gap-3 text-xl font-medium"><ShieldCheck size={20}/> Privacy preferences</h3>
        <p className="text-sm text-[var(--cl-muted)]">Permissions last 90 days from saving. Turn them off to stop future transfers. Providers may keep prior submissions under their own policies.</p>
        {policy.expires && <p className="text-xs">Last consent period ends {new Date(policy.expires * 1000).toLocaleString()}</p>}
        {permissions.map(([key, title, detail]) => <label key={key} className="privacy-choice">
          <input type="checkbox" disabled={busy} checked={policy[key]} onChange={e => setPolicy({ ...policy, [key]: e.target.checked })}/>
          <span>{title}<span className="mt-1 block text-sm font-normal text-[var(--cl-muted)]">{detail}</span></span>
        </label>)}
        <label>Resume retention
          <select disabled={busy} value={policy.retention_days} onChange={e => setPolicy({ ...policy, retention_days: Number(e.target.value) })}
            className="mt-2 w-full rounded-xl border border-[var(--cl-border)] bg-[var(--cl-bg)] p-3">
            <option value={0}>Keep until I delete</option>
            {[30, 90, 365].map(days => <option key={days} value={days}>Delete after {days} days</option>)}
          </select>
        </label>
        {policy.retention_days > 0 && <p className="text-sm text-[var(--cl-danger)]">Automatic deletion includes existing versions older than this limit and their related interviews and roadmaps. This cannot be undone.</p>}
        <button className="account-action w-full" disabled={busy}>{busy ? 'Please wait...' : 'Save preferences'}</button>
      </form>
    </div>
    <UsagePanel/>
    <AiStatus/>
  </div>
}
