import { useEffect, useState } from 'react'
import { directory, govern, operations } from '../../services/api/organizations'
import { AdminUsage } from '../auth/UsagePanel'

export default function Platform({ view }) {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [more, setMore] = useState(false)
  useEffect(() => {
    if (view === 'usage') return
    let active = true
    const request = view === 'operations' ? operations() : directory()
    request.then(result => {
      if (active) {
        setData(result)
        setMore(result.length === 100)
      }
    }).catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [view])

  async function change(row, payload) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (!row) {
        const next = await directory(data.at(-1).id)
        setMore(next.length === 100)
        setData([...data,...next])
      } else {
        await govern(row.id, payload)
        if ('suspended' in payload) setData(data.map(item => item.id === row.id ? {...row,...payload} : item))
        setNotice('Updated '+row.name+'.')
      }
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  if (view === 'usage') return <section className="account-panel"><AdminUsage/></section>
  return <fieldset className="account-panel min-w-0 space-y-5" disabled={busy}>
    <h2 className="font-display text-3xl">{view === 'operations' ? 'Service health' : 'Institution directory'}</h2>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {(busy || (!data && !error)) && <p role="status">Updating…</p>}
    {data && view === 'operations' && <>
      <p>Monitor · {data.monitor} · Workers · {data.workers ?? 'Unknown'}</p>
      <h3 className="font-semibold">Task queue</h3>
      {!Object.keys(data.queue).length && <p>No pending tasks.</p>}
      {Object.entries(data.queue).map(([state,row]) => <p key={state}>{state} · {row.count} tasks · {row.overdue_seconds}s overdue</p>)}
      <h3 className="font-semibold">Recent errors</h3>
      {!data.errors.length && <p>{data.monitor === 'online' ? 'No recent errors.' : 'Monitoring unavailable.'}</p>}
      {data.errors.map((e,i) => <p key={i} className="break-words">{e.at} · {e.event} · {e.route || e.exception} {e.status}</p>)}
    </>}
    {Array.isArray(data) && <>
      {!data.length && <p>No registered institutions.</p>}
      {data.map(row => <article key={row.id} className="space-y-3 border-t border-[var(--cl-border)] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 break-words"><strong>{row.name}</strong><p>#{row.id} · {row.kind.replaceAll('_',' ')} · {row.suspended ? 'Suspended' : 'Active'}</p></div>
          <button className="file-control" onClick={() => {
            if (window.confirm((row.suspended ? 'Restore ' : 'Suspend ')+row.name+' (#'+row.id+')?')) change(row,{ suspended: !row.suspended })
          }}>{row.suspended ? 'Restore' : 'Suspend'}</button>
        </div>
        <details><summary className="cursor-pointer">Recover administrator access</summary>
          <form className="mt-3 space-y-3" onSubmit={e => {
            e.preventDefault()
            const id = Number(new FormData(e.currentTarget).get('member'))
            if (window.confirm('Promote verified placement officer #'+id+' at '+row.name+'?')) change(row,{recover_member_id:id})
          }}>
            <p>Verify authorization independently. Recovery requires an institution without an administrator.</p>
            <label>Placement officer membership ID<input required type="number" min="1" max="2147483647" name="member"/></label>
            <button className="account-action">Restore administrator access</button>
          </form>
        </details>
      </article>)}
      {more && <button className="account-link" onClick={() => change()}>Load more</button>}
    </>}
  </fieldset>
}
