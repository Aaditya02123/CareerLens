import { useState } from 'react'
import { Sparkles, Check } from 'lucide-react'
import { syncInterviewGapsToRoadmap } from '../../../services/api/interviewProctoring'
import { practiceTasks } from './scorecardFeedback'

export default function InterviewFeedbackSection({ scorecard }) {
  const tasks = practiceTasks(scorecard?.answer_evaluations)
  const [syncing, setSyncing] = useState(false)
  const [synced, setSynced] = useState(false)
  const [syncMsg, setSyncMsg] = useState('')

  const handleSyncRoadmap = async () => {
    if (!scorecard?.session_id || syncing || synced) return
    setSyncing(true)
    setSyncMsg('')

    try {
      const res = await syncInterviewGapsToRoadmap(scorecard.session_id)
      setSynced(true)
      setSyncMsg(`Added ${res.added_count} targeted gaps to your roadmap!`)
    } catch (err) {
      setSyncMsg(err?.message || 'Sync failed.')
    } finally {
      setSyncing(false)
    }
  }

  return (
    <section
      className="rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 sm:p-6"
      aria-labelledby="interview-feedback-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--cl-accent)]">
            Practice plan
          </p>
          <h3
            id="interview-feedback-heading"
            className="mt-2 text-lg font-medium text-[var(--cl-text)]"
          >
            What to practice next
          </h3>
        </div>

        {scorecard?.session_id && scorecard?.evaluated_answer_count > 0 && (
          <div className="flex flex-col items-end gap-1">
            <button
              type="button"
              onClick={handleSyncRoadmap}
              disabled={syncing || synced}
              className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold shadow-sm transition ${
                synced
                  ? 'bg-[var(--cl-success)] text-[var(--cl-accent-contrast)] cursor-default'
                  : 'bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)] hover:bg-[var(--cl-accent-hover)]'
              }`}
            >
              {synced ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Synced to Roadmap
                </>
              ) : syncing ? (
                'Syncing...'
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  Add gaps to roadmap
                </>
              )}
            </button>
            {syncMsg && <span role="status" className={`text-xs font-medium ${synced ? 'text-[var(--cl-success)]' : 'text-[var(--cl-danger)]'}`}>{syncMsg}</span>}
          </div>
        )}
      </div>

      {tasks.length ? (
        <ol className="mt-3 divide-y divide-[var(--cl-border)]">
          {tasks.map(({ criterion, question, task, order }) => (
            <li key={criterion.criterion_id} className="py-3 text-sm [overflow-wrap:anywhere]">
              <div className="flex items-baseline justify-between gap-3 font-medium text-[var(--cl-text)]">
                <span>{criterion.criterion_name}</span>
                <span className="shrink-0">{criterion.score} / 5</span>
              </div>
              <p className="mt-1 leading-5 text-[var(--cl-text-soft)]">{task}</p>
              {question && (
                <details className="mt-2 text-xs leading-5 text-[var(--cl-muted)]">
                  <summary className="cursor-pointer font-medium text-[var(--cl-accent)]">
                    Review question {order}
                  </summary>
                  <p className="mt-1">{question}</p>
                </details>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-4 text-sm text-[var(--cl-muted)]">
          {scorecard?.evaluated_answer_count
            ? 'No specific practice tasks were identified. Review your scored answers below.'
            : 'Practice tasks will appear after evaluation.'}
        </p>
      )}
    </section>
  )
}
