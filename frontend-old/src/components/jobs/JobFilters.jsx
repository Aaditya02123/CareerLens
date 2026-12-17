import { useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'

export default function JobFilters({
  search,
  location,
  experienceLevel,
  source,
  resultCount = null,
  onSearchChange,
  onLocationChange,
  onExperienceChange,
  onSourceChange,
  onClear,
}) {
  const [expanded, setExpanded] = useState(false)

  const activeAdvancedCount = [location, experienceLevel, source].filter(Boolean).length
  const hasFilters = Boolean(search || activeAdvancedCount > 0)

  return (
    <div role="search" aria-label="Filter roles" className="block rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-4 shadow-xs">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[200px] flex-1">
          <input
            type="search"
            value={search}
            aria-label="Search roles"
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search job titles or keywords..."
            className="h-10 w-full rounded-[var(--radius-md)] border border-[var(--cl-input-border)] bg-[var(--cl-input-bg)] px-3.5 text-sm text-[var(--cl-text)] outline-none transition placeholder:text-[var(--cl-faint)] focus:border-[var(--cl-accent)]"
          />
        </div>

        {typeof resultCount === 'number' && (
          <span className="text-xs font-medium text-[var(--cl-muted)]">
            {resultCount} {resultCount === 1 ? 'role' : 'roles'}
          </span>
        )}

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className={[
            'inline-flex h-10 items-center gap-2 rounded-[var(--radius-md)] border px-3.5 text-sm font-medium transition',
            expanded || activeAdvancedCount > 0
              ? 'border-[var(--cl-accent)] bg-[var(--cl-accent-soft)] text-[var(--cl-accent)]'
              : 'border-[var(--cl-border-strong)] bg-[var(--cl-surface-soft)] text-[var(--cl-text)] hover:border-[var(--cl-accent)]',
          ].join(' ')}
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          <span>Filters{activeAdvancedCount > 0 ? ` (${activeAdvancedCount})` : ''}</span>
        </button>

        {hasFilters && (
          <button
            type="button"
            onClick={onClear}
            className="h-10 rounded-[var(--radius-md)] border border-[var(--cl-border)] px-3 text-xs font-medium text-[var(--cl-muted)] transition hover:border-[var(--cl-border-strong)] hover:text-[var(--cl-text)]"
          >
            Clear
          </button>
        )}
      </div>

      {expanded && (
        <div className="mt-3 grid gap-2.5 border-t border-[var(--cl-border)] pt-3 sm:grid-cols-3">
          <input
            type="text"
            aria-label="Filter by location"
            value={location}
            onChange={(event) => onLocationChange(event.target.value)}
            placeholder="Location"
            className="h-10 rounded-[var(--radius-md)] border border-[var(--cl-input-border)] bg-[var(--cl-input-bg)] px-3 text-sm text-[var(--cl-text)] outline-none placeholder:text-[var(--cl-faint)] focus:border-[var(--cl-accent)]"
          />

          <select
            aria-label="Filter by experience level"
            value={experienceLevel}
            onChange={(event) => onExperienceChange(event.target.value)}
            className="h-10 rounded-[var(--radius-md)] border border-[var(--cl-input-border)] bg-[var(--cl-input-bg)] px-3 text-sm text-[var(--cl-text)] outline-none focus:border-[var(--cl-accent)]"
          >
            <option value="">All experience levels</option>
            <option value="internship">Internship</option>
            <option value="entry">Entry level</option>
            <option value="junior">Junior</option>
            <option value="mid">Mid level</option>
            <option value="senior">Senior</option>
          </select>

          <input
            type="text"
            aria-label="Filter by source"
            value={source}
            onChange={(event) => onSourceChange(event.target.value)}
            placeholder="Source (e.g. campus, linkedin)"
            className="h-10 rounded-[var(--radius-md)] border border-[var(--cl-input-border)] bg-[var(--cl-input-bg)] px-3 text-sm text-[var(--cl-text)] outline-none placeholder:text-[var(--cl-faint)] focus:border-[var(--cl-accent)]"
          />
        </div>
      )}
    </div>
  )
}
