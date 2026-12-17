import { useState } from 'react'
import { AlertTriangle, CheckCircle2, GitBranch, RefreshCw, ShieldCheck } from 'lucide-react'
import { syncInterviewGapsToRoadmap } from '../../../services/api/interviewProctoring'

export default function AuthenticityAuditCard({ sessionId, authenticitySummary }) {
  const [syncing, setSyncing] = useState(false)
  const [syncResult, setSyncResult] = useState(null)
  const [syncError, setSyncError] = useState('')

  if (!authenticitySummary && !sessionId) return null

  const repos = Array.isArray(authenticitySummary?.repositories)
    ? authenticitySummary.repositories
    : []
  const verifiedSkills = Array.isArray(authenticitySummary?.verified_resume_skills)
    ? authenticitySummary.verified_resume_skills
    : []
  const unverifiedSkills = Array.isArray(authenticitySummary?.unverified_resume_skills)
    ? authenticitySummary.unverified_resume_skills
    : []
  const flags = Array.isArray(authenticitySummary?.authenticity_flags)
    ? authenticitySummary.authenticity_flags
    : []
  const missingPractices = Array.isArray(authenticitySummary?.missing_engineering_practices)
    ? authenticitySummary.missing_engineering_practices
    : []

  const handleSyncRoadmap = async () => {
    if (!sessionId || typeof syncInterviewGapsToRoadmap !== 'function') return
    setSyncing(true)
    setSyncError('')
    try {
      const result = await syncInterviewGapsToRoadmap(sessionId)
      setSyncResult(result)
    } catch (err) {
      setSyncError(err?.message || 'Could not sync interview gaps to Learning Roadmap.')
    } finally {
      setSyncing(false)
    }
  }

  return (
    <section
      aria-label="Ownership & Authenticity Audit"
      className="rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--cl-accent)]/15 text-[var(--cl-accent)]">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--cl-accent)]">
              Ownership &amp; Gap Loop
            </p>
            <h3 className="text-base font-medium text-[var(--cl-text)]">
              {authenticitySummary
                ? 'Resume Claims vs. GitHub Code vs. Verbal Defense'
                : 'Interview Gap to Learning Roadmap Sync'}
            </h3>
          </div>
        </div>

        {sessionId && (
          <button
            type="button"
            onClick={handleSyncRoadmap}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cl-accent)]/40 bg-[var(--cl-accent)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--cl-accent)] hover:bg-[var(--cl-accent)]/20 transition disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>
              {syncing ? 'Syncing Gaps...' : 'Sync Weaknesses & Repo Gaps to Roadmap'}
            </span>
          </button>
        )}
      </div>

      {syncResult && (
        <div className="rounded-xl border border-[var(--cl-success)]/30 bg-[var(--cl-success-soft)] px-3.5 py-2 text-xs text-[var(--cl-success)]">
          Synced {syncResult.added_count ?? 0} new focus task(s) to Learning Roadmap
          {syncResult.added_skills?.length > 0
            ? `: ${syncResult.added_skills.join(', ')}`
            : ' (existing tasks already tracked).'}
        </div>
      )}

      {syncError && (
        <p className="text-xs text-[var(--cl-danger)]">{syncError}</p>
      )}

      {authenticitySummary && (
        <div className="space-y-4">
          {/* 3-Column Comparison: Claimed -> Evidenced -> Defended */}
          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] p-3.5 space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--cl-muted)]">
                1. Claimed on Resume
              </p>
              <p className="text-xs text-[var(--cl-text)]">
                {verifiedSkills.length + unverifiedSkills.length} total skill claims •{' '}
                {(authenticitySummary.claimed_projects || []).length} project(s)
              </p>
              {unverifiedSkills.length > 0 && (
                <p className="text-[11px] text-[var(--cl-warning)]">
                  Outside attached repo: {unverifiedSkills.slice(0, 4).join(', ')}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] p-3.5 space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--cl-muted)]">
                2. Evidenced in Repository
              </p>
              {repos.map((repo) => (
                <div key={repo.repo_full_name} className="text-xs text-[var(--cl-text)] space-y-0.5">
                  <div className="flex items-center gap-1.5 font-medium">
                    <GitBranch className="h-3 w-3 text-[var(--cl-accent)]" />
                    <span className="truncate">{repo.repo_full_name}</span>
                  </div>
                  <p className="text-[11px] text-[var(--cl-muted)]">
                    {repo.analyzed_commit_count} commits •{' '}
                    {repo.single_bulk_dump_suspected ? 'Bulk dump pattern' : 'Incremental'} •{' '}
                    Tests: {repo.has_tests ? 'Yes' : 'Missing'}
                  </p>
                </div>
              ))}
              {verifiedSkills.length > 0 && (
                <p className="text-[11px] text-[var(--cl-success)] flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                  Verified in code: {verifiedSkills.slice(0, 4).join(', ')}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] p-3.5 space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--cl-muted)]">
                3. Defended Verbally in Interview
              </p>
              <p className="text-sm font-semibold text-[var(--cl-text)]">
                {authenticitySummary.verbal_defense_verdict || 'Pending Evaluation'}
              </p>
              {authenticitySummary.verbal_defense_score !== null &&
                authenticitySummary.verbal_defense_score !== undefined && (
                  <p className="text-[11px] text-[var(--cl-muted)]">
                    Technical defense avg: {Number(authenticitySummary.verbal_defense_score).toFixed(2)} / 5
                  </p>
                )}
            </div>
          </div>

          {(flags.length > 0 || missingPractices.length > 0) && (
            <div className="rounded-xl border border-[var(--cl-warning)]/30 bg-[var(--cl-warning-soft)] p-3.5 space-y-1.5 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-[var(--cl-warning)] text-[11px] uppercase tracking-wider">
                <AlertTriangle className="h-3.5 w-3.5" />
                Authenticity &amp; Engineering Signals
              </p>
              <ul className="list-disc pl-5 space-y-1 text-[var(--cl-warning)] text-[11px]">
                {flags.map((flag, idx) => (
                  <li key={`flag-${idx}`}>{flag}</li>
                ))}
                {missingPractices.map((practice, idx) => (
                  <li key={`practice-${idx}`}>Missing practice: {practice}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
