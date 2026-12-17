import ScorecardStatus from './ScorecardStatus'

function Metric({ label, value }) {
  return (
    <div className="rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--cl-muted)]">
        {label}
      </p>
      <p className="font-display mt-2 text-2xl text-[var(--cl-text)]">{value}</p>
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

  const ranked = (scorecard?.competency_scores ?? [])
    .filter(({ score, competency_reference }) => Number.isFinite(score) && competency_reference)
    .sort((a, b) => b.score - a.score)
  const best = ranked[0]
  const lowest = ranked.at(-1)

  return (
    <section
      className="rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-7"
      aria-labelledby="interview-scorecard-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <span className="cv6-eval-badge uppercase tracking-[0.1em]">
            Interview scorecard
          </span>
          <h2
            id="interview-scorecard-heading"
            className="font-display mt-2 text-2xl text-[var(--cl-text)] sm:text-3xl"
          >
            Your interview feedback
          </h2>
        </div>

        <ScorecardStatus
          scorecardStatus={scorecard?.status}
          sessionStatus={session?.status}
        />
      </div>

      {best && (
        <p className="cv6-cyan-field mt-4 rounded-xl px-4 py-3 text-sm leading-6 text-[var(--cl-text)]">
          {ranked.length === 1 ? (
            <>You scored <strong>{best.score.toFixed(2)}/5</strong> in {best.competency_reference}.</>
          ) : best.score === lowest.score ? (
            <>You scored <strong>{best.score.toFixed(2)}/5</strong> across all {ranked.length} competencies.</>
          ) : (
            <>
              Your highest score was in <strong>{best.competency_reference}</strong> ({best.score.toFixed(2)}/5).
              {' '}Your lowest was in <strong>{lowest.competency_reference}</strong> ({lowest.score.toFixed(2)}/5).
            </>
          )}
        </p>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="cv6-spotlight-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8AE9FF]">
            Overall score
          </p>
          {hasScore ? (
            <p className="font-display mt-2 text-3xl text-white">
              {Number(overallScore).toFixed(2)}
              <span className="ml-1 text-sm font-normal text-white/60">
                / 5
              </span>
            </p>
          ) : (
            <p className="mt-3 text-sm text-white/70">Not available yet</p>
          )}
          {scorecard?.status === 'partial' && (
            <p className="mt-2 text-xs leading-5 text-white/65">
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
        <p className="mt-5 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-4 text-sm leading-6 text-[var(--cl-muted)]">
          Evaluation has not started. Choose an answer below to begin an
          explicit evaluation.
        </p>
      )}
    </section>
  )
}
