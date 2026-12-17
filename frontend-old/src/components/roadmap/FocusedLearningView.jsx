import RoadmapResourceSection from './RoadmapResourceSection'

function hasAvailableEffort(item) {
  return (
    item?.effort_available === true &&
    Number.isFinite(item.minimum_hours) &&
    Number.isFinite(item.maximum_hours)
  )
}

function getStatusStyles(status) {
  if (status === 'missing') {
    return 'border-[var(--cl-danger)]/35 bg-[var(--cl-danger-soft)] text-[var(--cl-danger)]'
  }

  return 'border-[var(--cl-warning)]/35 bg-[var(--cl-warning-soft)] text-[var(--cl-warning)]'
}

export default function FocusedLearningView({
  item,
  isUpdating,
  updateError,
  onProgressChange,
  resourceData,
  resourceLoading,
  resourceError,
  isResourcesExpanded,
  onToggleResources,
  onRetryResources,
  onPracticeRetry,
  onBack,
}) {
  const effortAvailable = hasAvailableEffort(item)

  return (
    <section
      className="rounded-[var(--radius-lg)] border border-[var(--cl-accent)]/40 bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-6"
      aria-labelledby="focused-learning-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--cl-accent)]">
            Today&apos;s focused task
          </p>

          <h2
            id="focused-learning-heading"
            className="mt-1 text-2xl font-semibold tracking-tight text-[var(--cl-text)]"
          >
            {item.skill || 'Unnamed skill'}
          </h2>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="rounded-[var(--radius-md)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface-soft)] px-3 py-1.5 text-xs font-medium text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
        >
          Back to roadmap
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <span className="rounded-full border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--cl-text-soft)]">
          {item.priority || 'unknown'} priority
        </span>

        <span
          className={[
            'rounded-full border px-2.5 py-0.5 text-xs font-medium',
            getStatusStyles(item.status),
          ].join(' ')}
        >
          {item.status || 'unknown'}
        </span>
      </div>

      <p className="mt-4 max-w-2xl text-sm leading-6 text-[var(--cl-text-soft)]">
        {item.reason || 'No reason was provided.'}
      </p>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div className="rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] p-4">
          <p className="text-xs font-semibold text-[var(--cl-muted)]">
            Expected time
          </p>

          {effortAvailable ? (
            <p className="mt-1.5 text-lg font-semibold text-[var(--cl-accent)]">
              {item.minimum_hours}–{item.maximum_hours} hours
            </p>
          ) : (
            <p className="mt-1.5 text-sm text-[var(--cl-muted)]">
              Estimate unavailable
            </p>
          )}
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[var(--cl-muted)]">
                Current progress
              </p>
              <p className="mt-1 text-sm font-medium text-[var(--cl-text)]">
                {item.progress_status === 'completed'
                  ? 'Completed'
                  : item.progress_status === 'in_progress'
                    ? 'In progress'
                    : item.progress_status === 'not_started'
                      ? 'Not started'
                      : 'Status unavailable'}
              </p>
            </div>

            <label className="sr-only" htmlFor={`focused-progress-${item.id}`}>
              Update progress for {item.skill || 'this skill'}
            </label>

            <select
              id={`focused-progress-${item.id}`}
              value={item.progress_status || ''}
              onChange={(event) => onProgressChange(item.id, event.target.value)}
              disabled={isUpdating}
              className="min-w-[150px] rounded-[var(--radius-sm)] border border-[var(--cl-input-border)] bg-[var(--cl-input-bg)] px-3 py-1.5 text-xs font-medium text-[var(--cl-text)] outline-none focus:border-[var(--cl-accent)] disabled:opacity-50"
            >
              <option value="not_started">Not started</option>
              <option value="in_progress">In progress</option>
              <option value="completed">Completed</option>
            </select>
          </div>

          {isUpdating && (
            <p className="mt-2 text-xs text-[var(--cl-muted)]">Saving progress...</p>
          )}

          {updateError && (
            <p className="mt-2 text-xs text-[var(--cl-danger)]" role="alert">
              {updateError}
            </p>
          )}
        </div>
      </div>

      {item.progress_status === 'completed' && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--cl-success)]/35 bg-[var(--cl-success-soft)] p-4">
          <p className="text-sm font-medium text-[var(--cl-success)]">
            Skill completed. Check readiness with a quick retry question or return to your roadmap.
          </p>
          {onPracticeRetry ? (
            <button
              type="button"
              onClick={() => onPracticeRetry({ skill: item.skill })}
              className="rounded-[var(--radius-sm)] bg-[var(--cl-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)]"
            >
              Practice a retry question
            </button>
          ) : null}
        </div>
      )}

      <RoadmapResourceSection
        resourceKey={`focused-${item.id}`}
        resourceData={resourceData}
        resourceLoading={resourceLoading}
        resourceError={resourceError}
        isExpanded={isResourcesExpanded}
        onToggle={onToggleResources}
        onRetry={onRetryResources}
      />
    </section>
  )
}
