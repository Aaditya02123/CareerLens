import LearningResourceGrid from './LearningResourceGrid'

export default function RoadmapResourceSection({
  resourceKey,
  resourceData,
  resourceLoading,
  resourceError,
  isExpanded,
  onToggle,
  onRetry,
}) {
  const resourceSectionId = `roadmap-resources-${resourceKey}`
  const resources = Array.isArray(resourceData?.resources)
    ? resourceData.resources
    : []

  return (
    <div className="mt-5 border-t border-[var(--cl-border)] pt-4">
      <button
        type="button"
        aria-expanded={isExpanded}
        aria-controls={resourceSectionId}
        aria-label={
          isExpanded
            ? 'Hide learning resources'
            : 'Explore learning resources'
        }
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cl-accent)]"
      >
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--cl-accent)]">
          Learning resources
        </span>

        <span className="text-xs text-[var(--cl-muted)]">
          {isExpanded ? 'Hide resources' : 'Explore resources'}
        </span>
      </button>

      <div
        id={resourceSectionId}
        className="mt-4"
        aria-live="polite"
        hidden={!isExpanded}
      >
        {resourceLoading ? (
          <div
            className="rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] p-4"
            aria-label="Loading learning resources"
          >
            <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--cl-surface-muted)]" />
            <div className="mt-3 h-3 w-1/3 animate-pulse rounded bg-[var(--cl-surface-muted)]" />
          </div>
        ) : resourceError ? (
          <div
            className="rounded-xl border border-[var(--cl-danger)]/30 bg-[var(--cl-danger)]/[0.035] p-4"
            role="alert"
          >
            <p className="text-xs leading-5 text-[var(--cl-danger)]">
              Learning resources are temporarily unavailable.
            </p>

            <p className="mt-1 text-[11px] leading-5 text-[var(--cl-danger)]">
              {resourceError}
            </p>

            <button
              type="button"
              onClick={onRetry}
              className="mt-3 rounded-lg border border-[var(--cl-danger)]/30 px-3 py-2 text-xs font-medium text-[var(--cl-danger)] transition hover:bg-[var(--cl-danger-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-red-200/70"
            >
              Retry
            </button>
          </div>
        ) : resources.length === 0 ? (
          <div className="rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] p-4">
            <p className="text-xs leading-5 text-[var(--cl-muted)]">
              No curated learning resources are currently available for this skill.
            </p>
          </div>
        ) : (
          <LearningResourceGrid resources={resources} />
        )}
      </div>
    </div>
  )
}
