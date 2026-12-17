import AuthenticityAuditCard from './AuthenticityAuditCard'
import CompetencyBreakdown from './CompetencyBreakdown'
import InterviewFeedbackSection from './InterviewFeedbackSection'
import QuestionEvaluationList from './QuestionEvaluationList'
import ScorecardOverview from './ScorecardOverview'
import ProctoringTimelineBanner from '../ProctoringTimelineBanner'

export default function InterviewScorecard({
  scorecard,
  session,
  expandedId,
  evaluatingAnswerId,
  evaluationErrors,
  onToggleQuestion,
  onEvaluateAnswer,
  onRetrySimilar,
}) {
  return (
    <div className="space-y-5">
      <ScorecardOverview scorecard={scorecard} session={session} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <CompetencyBreakdown competencies={scorecard?.competency_scores} />
        <InterviewFeedbackSection scorecard={scorecard} />
      </div>

      {session?.id && <ProctoringTimelineBanner sessionId={session.id} />}
      {scorecard?.authenticity_summary && (
        <details className="rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)]">
          <summary className="cursor-pointer p-4 text-sm font-medium text-[var(--cl-text)]">
            Review résumé and GitHub evidence
          </summary>
          <AuthenticityAuditCard authenticitySummary={scorecard.authenticity_summary} />
        </details>
      )}

      <QuestionEvaluationList
        session={session}
        scorecard={scorecard}
        expandedId={expandedId}
        evaluatingAnswerId={evaluatingAnswerId}
        evaluationErrors={evaluationErrors}
        onToggle={onToggleQuestion}
        onEvaluate={onEvaluateAnswer}
        onRetrySimilar={onRetrySimilar}
      />
    </div>
  )
}
