import { useState } from 'react'

export default function RepositoryEvidence({ dossier }) {
  const [filter, setFilter] = useState('')
  const index = dossier.evidence_index
  if (!index) return null
  const history = dossier.authenticity_signals
  const rows = index.symbols.filter(row =>
    [row.file, row.symbol, row.endpoint, ...row.calls, ...row.topics].join(' ').toLowerCase().includes(filter.trim().toLowerCase()))
  return (
    <section className="rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-4 text-xs space-y-2 break-words">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="text-sm">{dossier.repo_full_name}</strong>
        <span className="rounded-full bg-[var(--cl-surface-muted)] px-3 py-1 font-mono">
          {dossier.private ? 'Private' : 'Public'} · {index.commit.slice(0, 10)}
        </span>
      </div>
      <p>{index.symbols.length} symbols · {Object.keys(index.coverage).length} of {index.eligible_files} eligible files sampled
        {index.tree_truncated && ' · GitHub returned a partial tree'}</p>
      <p className="text-[var(--cl-muted)]">{history.analyzed_commit_count} commits sampled{history.is_fork && ' · Fork'}.
        History alone cannot establish authorship.</p>
      <details>
        <summary className="cursor-pointer font-semibold">Files and frameworks</summary>
        <p className="my-2">{[...dossier.detected_frameworks, ...index.folders].join(' · ')}</p>
        {!!index.unavailable?.length && <p>Not sampled or unavailable · {index.unavailable.join(' · ')}</p>}
        <ul className="max-h-40 overflow-auto">{Object.entries(index.coverage).map(([path, status]) =>
          <li key={path}>{path} · {status}</li>)}</ul>
      </details>
      {index.symbols.length ? <>
        <input type="search" aria-label={'Filter symbols in ' + dossier.repo_full_name}
          className="w-full rounded-xl border border-[var(--cl-border)] bg-[var(--cl-input-bg)] px-3 py-2"
          value={filter} onChange={event => setFilter(event.target.value)} placeholder="Search files, symbols or topics" />
        <ul className="max-h-60 overflow-auto divide-y divide-[var(--cl-border)]">
          {rows.map((row, i) => (
            <li key={i} className="py-2 space-y-1">
              <strong>{row.within && row.within + '.'}{row.symbol} {row.endpoint}</strong>
              <a className="block underline underline-offset-2" target="_blank" rel="noopener noreferrer"
                href={'https://github.com/' + dossier.repo_full_name + '/blob/' + index.commit + '/' + row.file.split('/').map(encodeURIComponent).join('/') + '#L' + row.start + '-L' + row.end}>
                {row.file} · L{row.start}–{row.end} ↗
              </a>
              <p className="text-[var(--cl-muted)]">{row.topics.join(' · ')}</p>
              {!!row.calls.length && <p>Calls {row.calls.join(', ')}</p>}
              {!!row.possible_links.length && <p>Possible links · {row.possible_links.join(', ')}</p>}
            </li>
          ))}
          {!rows.length && <li>No matching symbols</li>}
        </ul>
      </> : <p>No supported symbols found. Select another repository for Project Defence.</p>}
    </section>
  )
}
