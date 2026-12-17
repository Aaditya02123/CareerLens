import ScorecardStatus from './ScorecardStatus'

function Metric({ label, value }) {
  return (
    <div className="rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] p-3">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cl-faint)]">
        {label}
      </p>
      <p className="mt-2 text-xl font-medium text-[var(--cl-text)]">{value}</p>
    </div>
  )
}

export default function ScorecardOverview({ scorecard, session }) {
  const overallScore = scorecard?.overall_score
  const hasScore =
    overallScore !== null &&
    overallScore !== undefined &&
    Number.isFinite(Number(overallScore))
  const competencyCount = Array.isArray(scorecard?.competency_scores)
    ? scorecard.competency_scores.length
    : 0
  const pendingCount = Array.isArray(scorecard?.pending_answer_ids)
    ? scorecard.pending_answer_ids.length
    : 0

  const evaluations = Array.isArray(scorecard?.answer_evaluations)
    ? scorecard.answer_evaluations
    : []
  const topStrength = evaluations
    .flatMap((ev) => (Array.isArray(ev?.strengths) ? ev.strengths : []))
    .find(Boolean)
  const topMissed = evaluations
    .flatMap((ev) => [
      ...(Array.isArray(ev?.missing_nuances) ? ev.missing_nuances : []),
      ...(Array.isArray(ev?.improvement_areas) ? ev.improvement_areas : []),
    ])
    .find(Boolean)
  const topExcerpt = evaluations
    .flatMap((ev) => {
      const criterionExcerpt = Array.isArray(ev?.criteria)
        ? ev.criteria.flatMap((c) => c?.evidence_excerpts || [])
        : []
      return [...criterionExcerpt, ev?.answer]
    })
    .find(Boolean)

  return (
    <section
      className="rounded-2xl border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-7"
      aria-labelledby="interview-scorecard-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--cl-accent)]">
            Interview scorecard
          </p>
          <h2
            id="interview-scorecard-heading"
            className="mt-1 text-2xl font-semibold tracking-tight text-[var(--cl-text)]"
          >
            Your interview feedback
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-[var(--cl-muted)]">
            Grounded in what you actually wrote or said and evaluated against role criteria.
          </p>
        </div>

        <ScorecardStatus
          scorecardStatus={scorecard?.status}
          sessionStatus={session?.status}
        />
      </div>

      {(topStrength || topMissed || topExcerpt) && (
        <div className="mt-5 grid gap-3 rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-4 md:grid-cols-3">
          <div>
            <p className="text-xs font-semibold text-[var(--cl-success)]">
              Demonstrated
            </p>
            <p className="mt-1 text-sm text-[var(--cl-text)]">
              {topStrength || 'Responded directly to the prompt.'}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold text-[var(--cl-warning)]">
              Missed
            </p>
            <p className="mt-1 text-sm text-[var(--cl-text)]">
              {topMissed || 'Add deeper edge cases or measurable outcomes.'}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold text-[var(--cl-muted)]">
              Supporting answer excerpt
            </p>
            <p className="mt-1 line-clamp-3 text-sm italic text-[var(--cl-text-soft)]">
              {topExcerpt ? `“${String(topExcerpt).slice(0, 180)}”` : 'No transcript excerpt captured.'}
            </p>
          </div>
        </div>
      )}

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--cl-accent-soft)] bg-[var(--cl-accent-soft)] p-4 sm:col-span-2 lg:col-span-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--cl-accent)]/75">
            Overall score
          </p>
          {hasScore ? (
            <p className="mt-2 text-3xl font-semibold text-[var(--cl-accent)]">
              {Number(overallScore).toFixed(2)}
              <span className="ml-1 text-sm font-normal text-[var(--cl-muted)]">
                / 5
              </span>
            </p>
          ) : (
            <p className="mt-3 text-sm text-[var(--cl-muted)]">Not available yet</p>
          )}
          {scorecard?.status === 'partial' && (
            <p className="mt-2 text-xs leading-5 text-[var(--cl-accent)]/70">
              Provisional score from the answers evaluated so far.
            </p>
          )}
        </div>

        <Metric
          label="Answers evaluated"
          value={scorecard?.evaluated_answer_count ?? 0}
        />
        <Metric label="Awaiting evaluation" value={pendingCount} />
        <Metric label="Competencies assessed" value={competencyCount} />
      </div>

      {scorecard?.status === 'pending' && (
        <p className="mt-5 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] p-4 text-sm leading-6 text-[var(--cl-muted)]">
          Evaluation has not started. Choose an answer below to begin an
          explicit evaluation.
        </p>
      )}
    </section>
  )
}
