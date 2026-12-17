function MatchIndicator({ score }) {
  const percentage = Math.round((score || 0) * 100)

  return (
    <div className="flex items-center gap-2.5">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--cl-surface-muted)]">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#20D761] to-[#8AE9FF] transition-all"
          style={{ width: `${percentage}%` }}
        />
      </div>

      <span className="cv6-eval-badge">{percentage}%</span>
    </div>
  )
}

function SkillChip({ children, tone = 'matched' }) {
  return (
    <span
      className={[
        'rounded-full border px-2.5 py-0.5 text-xs font-medium',
        tone === 'missing'
          ? 'border-[var(--cl-warning)]/30 bg-[var(--cl-warning-soft)] text-[var(--cl-warning)]'
          : 'border-[var(--cl-success)]/25 bg-[var(--cl-success-soft)] text-[var(--cl-success)]',
      ].join(' ')}
    >
      {children}
    </span>
  )
}

export default function JobCard({
  job,
  recommendation,
  resumeFilename = '',
  onSelect,
}) {
  const matchScore = recommendation?.hybrid_score ?? null
  const matchedSkills = recommendation?.matched_required_skills ?? []
  const missingSkills = recommendation?.missing_required_skills ?? []

  // Show two prioritized requirements first to keep each card easy to scan
  const keyRequirements = [
    ...matchedSkills.slice(0, 2).map((skill) => ({ skill, status: 'matched' })),
    ...missingSkills
      .slice(0, Math.max(0, 2 - Math.min(2, matchedSkills.length)))
      .map((skill) => ({
        skill,
        status: 'missing',
      })),
  ]

  return (
    <article className="group rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 shadow-xs transition duration-200 hover:-translate-y-0.5 hover:border-[var(--cl-border-strong)] hover:bg-[var(--cl-card-hover)] hover:shadow-[var(--shadow-soft)]">
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="font-display truncate text-xl leading-snug text-[var(--cl-text)]">
              {job.title}
            </h3>

            <p className="mt-0.5 text-sm text-[var(--cl-muted)]">
              {job.company || 'Company not specified'}
              {job.location ? ` · ${job.location}` : ''}
            </p>
          </div>

          {matchScore !== null && (
            <div className="shrink-0 text-right">
              <div className="mb-1 text-[11px] font-medium uppercase tracking-wider text-[var(--cl-muted)]">
                Match
              </div>
              <MatchIndicator score={matchScore} />
            </div>
          )}
        </div>

        {keyRequirements.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[var(--cl-muted)]">
              Key requirements:
            </span>
            {keyRequirements.map((item) => (
              <SkillChip
                key={`${item.status}-${item.skill}`}
                tone={item.status}
              >
                {item.status === 'matched'
                  ? `✓ ${item.skill}`
                  : `Missing: ${item.skill}`}
              </SkillChip>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cl-border)] pt-3.5">
          <span className="text-xs text-[var(--cl-muted)]">
            {resumeFilename
              ? `Compared with ${resumeFilename}`
              : job.experience_level || job.source || 'Role requirements'}
          </span>

          <button
            type="button"
            onClick={() => onSelect?.(job)}
            className="cv6-nav-link text-sm font-semibold text-[var(--cl-text)]"
          >
            View comparison →
          </button>
        </div>
      </div>
    </article>
  )
}
