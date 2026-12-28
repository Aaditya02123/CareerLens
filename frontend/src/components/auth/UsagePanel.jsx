import { useState } from 'react'
import { ChartNoAxesColumn, RefreshCw } from 'lucide-react'
import { assignPlan, myUsage, usageReport } from '../../services/api/usage'

const labels = {
  analyses: 'Résumé analyses', interviews: 'AI interviews', repositories: 'Repository inspections',
  speech_seconds: 'Speech seconds', executions: 'Code runs', discoveries: 'Job searches',
  storage_bytes: 'Storage (MiB)', tokens: 'AI token budget',
}
const field = 'rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface)] px-3 py-2 text-sm'
const muted = 'text-sm text-[var(--cl-muted)]'
const number = n => n == null ? 'Unknown' : n.toLocaleString()
const money = n => n == null ? 'Unpriced' : '$' + (n / 1000000).toLocaleString('en-US', {
  minimumFractionDigits: 2, maximumFractionDigits: 6,
})
const format = (key, n) => key === 'storage_bytes' ? (n / 1048576).toFixed(2) : number(n)

export function AdminUsage({ onChange }) {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [month, setMonth] = useState('')
  const [account, setAccount] = useState('')
  const [filters, setFilters] = useState({})

  async function load(query, change) {
    setBusy(true)
    setError('')
    try {
      if (change) {
        await assignPlan(change.id, change.plan)
        await onChange?.()
      }
      setData(await usageReport(query))
      setFilters(query)
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  return <section className="mt-6 space-y-4 border-t border-[var(--cl-border)] pt-5">
    <h3 className="font-semibold">Usage administration</h3>
    <form className="flex flex-wrap items-center gap-2" onSubmit={e => {
      e.preventDefault()
      load({ ...(month && { month }), ...(account && { user_id: account }) })
    }}>
      <input aria-label="Usage month" className={field} type="month" value={month} onChange={e => setMonth(e.target.value)}/>
      <input aria-label="Account ID" className={field} type="number" min="1" max="2147483647" placeholder="All accounts"
        value={account} onChange={e => setAccount(e.target.value)}/>
      <button disabled={busy} className="file-control">{busy ? 'Loading…' : 'View report'}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {data && <>
      <p className={muted}>{data.period} · Costs include configured rates only. Plans and storage show current values.</p>
      <div className="overflow-x-auto">
        <table className="w-full whitespace-nowrap text-left text-sm">
          <caption className="sr-only">Account usage</caption>
          <thead><tr>{['Account', 'Plan', 'AI attempts', 'Failures', 'MiB', 'Estimated USD'].map(h =>
            <th className="p-2" key={h}>{h}</th>)}</tr></thead>
          <tbody>{data.users.map(row => <tr key={row.id} className="border-t border-[var(--cl-border)]">
            <td className="p-2">#{row.id}</td>
            <td className="p-2"><select aria-label={'Plan for account ' + row.id} disabled={busy} className={field}
              value={row.plan} onChange={e => {
                const plan = e.target.value
                if (window.confirm('Assign ' + plan + ' to account #' + row.id + ' now?')) load(filters, { id: row.id, plan })
              }}>
              {Object.keys(data.plans).map(name => <option key={name}>{name}</option>)}
            </select></td>
            <td className="p-2">{row.calls}</td><td className="p-2">{row.failed}</td>
            <td className="p-2">{format('storage_bytes', row.storage_bytes)}{row.missing_sizes ? ' + unknown' : ''}</td>
            <td className="p-2">{money(row.cost_micros)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {!data.users.length && <p>No matching accounts.</p>}
      {data.next_after && <button className="file-control" disabled={busy}
        onClick={() => load({ ...filters, after: data.next_after })}>Next accounts</button>}
      <h4 className="font-medium">Operations and provider usage</h4>
      {!data.breakdown.length && <p className={muted}>No operations recorded.</p>}
      <div className="grid gap-3 md:grid-cols-2">{data.breakdown.map((row, index) =>
        <article key={index} className="rounded-2xl bg-[var(--cl-surface-soft)] p-4 text-sm">
          <strong className="break-all">{row.provider ? [row.provider, row.model, row.operation].filter(Boolean).join(' · ') : labels[row.metric]}</strong>
          <p>{row.events} {row.status} · {money(row.cost_micros)}</p>
          {row.metric === 'tokens' ? <p className={muted}>Input {number(row.input_tokens)} · Output {number(row.output_tokens)}</p>
            : <p className={muted}>{row.units} units</p>}
          {!!row.unpriced && <p className={muted}>{row.unpriced} without cost data</p>}
        </article>)}</div>
    </>}
  </section>
}

export default function UsagePanel() {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function refresh() {
    setBusy(true)
    setError('')
    try { setData(await myUsage()) }
    catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  return <details className="account-panel" onToggle={event => {
    if (event.currentTarget.open && !busy) refresh()
  }}>
    <summary className="cursor-pointer font-medium">
      <ChartNoAxesColumn className="mr-2 inline" size={18}/> Usage and limits
    </summary>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <p>{data && <><strong className="capitalize">{data.plan}</strong> · {data.period} UTC</>}</p>
      <button className="file-control" disabled={busy} onClick={refresh}><RefreshCw size={15}/>{busy ? 'Refreshing…' : 'Refresh'}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {data && <>
      <div className="my-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Object.entries(data.metrics).map(([key, { used, reserved, limit }]) =>
          <div key={key} className="rounded-2xl bg-[var(--cl-surface-soft)] p-4">
            <p className={muted}>{labels[key]}</p>
            <p className="my-1 font-semibold tabular-nums">{format(key, used)} / {format(key, limit)}</p>
            <progress aria-label={labels[key]} className="h-2 w-full accent-[var(--cl-text)]" value={Math.min(used + reserved, limit)} max={limit || 1}/>
            <p className={muted}>{reserved ? number(reserved) + ' reserved' : used >= limit ? 'Limit reached' : format(key, limit - used) + ' left'}</p>
          </div>)}
      </div>
      <p className={muted}>Usage resets monthly in UTC. Storage includes all retained versions. Token budget includes estimates when providers omit counts.</p>
      {!!data.missing_sizes && <p role="status">{data.missing_sizes} older files still need size verification.</p>}
      {data.admin && <AdminUsage onChange={refresh}/>}
    </>}
  </details>
}
