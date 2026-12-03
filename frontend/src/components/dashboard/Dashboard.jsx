import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  FileText,
  LogIn,
  MessageSquare,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { fetchResumeInterviewSessions } from '../../services/api/interviewEvaluation'
import { fetchJobs, fetchRankedJobs } from '../../services/api/jobs'
import { fetchUserResumes } from '../../services/api/resumes'

function formatShortDate(value) {
  if (!value) return 'Recent'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Recent'
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
}

export default function Dashboard({ onNavigate }) {
  const { user, isAuthenticated, openAuthModal } = useAuth()
  const [audiencePreference, setAudiencePreference] = useState(() => {
    try {
      const saved = localStorage.getItem('careerlens-track')
      if (saved === 'student' || saved === 'professional') {
        return saved
      }
    } catch {
      // Ignore storage errors
    }
    return 'student'
  })

  const [loadingState, setLoadingState] = useState(false)
  const [resumes, setResumes] = useState([])
  const [topRole, setTopRole] = useState(null)
  const [recentSessions, setRecentSessions] = useState([])

  useEffect(() => {
    try {
      localStorage.setItem('careerlens-track', audiencePreference)
    } catch {
      // Ignore storage errors
    }
  }, [audiencePreference])

  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      setResumes([])
      setTopRole(null)
      setRecentSessions([])
      setLoadingState(false)
      return
    }

    let cancelled = false
    setLoadingState(true)

    async function loadReturningState() {
      try {
        const resumeList = await fetchUserResumes(user.id)
        const normalizedResumes = Array.isArray(resumeList) ? resumeList : []
        if (cancelled) return
        setResumes(normalizedResumes)

        const sortedResumes = normalizedResumes.toSorted(
          (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0),
        )
        const activeResume = sortedResumes[0] || null

        if (activeResume?.id) {
          const [rankedResult, sessionsResult] = await Promise.allSettled([
            fetchRankedJobs(activeResume.id, 1),
            fetchResumeInterviewSessions(activeResume.id),
          ])
          if (cancelled) return

          if (rankedResult.status === 'fulfilled') {
            const matches = Array.isArray(rankedResult.value)
              ? rankedResult.value
              : rankedResult.value?.matches || rankedResult.value?.items || []
            if (matches.length > 0) {
              setTopRole(matches[0])
            }
          }

          if (sessionsResult.status === 'fulfilled') {
            const list = Array.isArray(sessionsResult.value)
              ? sessionsResult.value
              : sessionsResult.value?.sessions || []
            setRecentSessions(list.slice(0, 3))
          }
        } else {
          const jobsPayload = await fetchJobs({ limit: 1 }).catch(() => null)
          if (cancelled) return
          const jobsList = Array.isArray(jobsPayload)
            ? jobsPayload
            : jobsPayload?.items || jobsPayload?.jobs || []
          if (jobsList.length > 0) {
            setTopRole(jobsList[0])
          }
        }
      } catch {
        if (!cancelled) {
          setResumes([])
          setTopRole(null)
          setRecentSessions([])
        }
      } finally {
        if (!cancelled) {
          setLoadingState(false)
        }
      }
    }

    loadReturningState()
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, user?.id])

  const latestResume = useMemo(() => {
    if (!resumes.length) return null
    return resumes.toSorted(
      (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0),
    )[0]
  }, [resumes])

  const handleNavigate = (section, options) => {
    if (typeof onNavigate === 'function') {
      onNavigate(section, options)
    }
  }

  const isReturningUser = isAuthenticated && Boolean(latestResume)

  if (loadingState) {
    return (
      <div className="space-y-4">
        <div className="h-44 animate-pulse rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-6" />
        <div className="h-32 animate-pulse rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-6" />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {isReturningUser ? (
        <>
          {/* Returning-user primary state */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-6">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--cl-accent)]">
                  Active preparation
                </p>
                <h2 className="text-xl font-semibold tracking-tight text-[var(--cl-text)] sm:text-2xl">
                  {topRole?.title || 'Select your next target role'}
                </h2>
                <p className="text-sm text-[var(--cl-muted)]">
                  Resume:{' '}
                  <span className="font-medium text-[var(--cl-text)]">
                    {latestResume.original_filename || `Resume #${latestResume.id}`}
                  </span>
                  {topRole?.company ? ` · ${topRole.company}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    handleNavigate('Interviews', {
                      jobId: topRole?.job_id ?? topRole?.id ?? null,
                    })
                  }
                  className="inline-flex items-center gap-2 rounded-[var(--radius-md)] bg-[var(--cl-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)]"
                >
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  <span>Resume practice</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('Roadmap')}
                  className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface-soft)] px-4 py-2.5 text-sm font-medium text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
                >
                  <BookOpen className="h-4 w-4 text-[var(--cl-accent)]" aria-hidden="true" />
                  <span>Continue learning</span>
                </button>
              </div>
            </div>
          </section>

          {/* Recent interview sessions & workspace shortcuts */}
          <div className="grid gap-5 lg:grid-cols-12">
            <section className="rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 lg:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-[var(--cl-text)]">
                  Recent sessions
                </h3>
                <button
                  type="button"
                  onClick={() => handleNavigate('Interviews')}
                  className="text-xs font-semibold text-[var(--cl-accent)] hover:underline"
                >
                  Open interviews
                </button>
              </div>

              {recentSessions.length > 0 ? (
                <ul className="mt-4 divide-y divide-[var(--cl-border)]">
                  {recentSessions.map((session) => (
                    <li
                      key={session.session_id || session.id}
                      className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[var(--cl-text)]">
                          {session.target_role || 'Mock Interview Session'}
                        </p>
                        <p className="text-xs text-[var(--cl-muted)]">
                          {formatShortDate(session.created_at)} ·{' '}
                          {session.status || 'In progress'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleNavigate('Interviews')}
                        className="shrink-0 rounded-[var(--radius-sm)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface-soft)] px-3 py-1.5 text-xs font-medium text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
                      >
                        Review
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-[var(--cl-muted)]">
                  No interview sessions recorded for this resume yet. Start a typed or spoken
                  practice round above.
                </p>
              )}
            </section>

            <section className="rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 lg:col-span-5">
              <h3 className="text-base font-semibold text-[var(--cl-text)]">
                Workspace shortcuts
              </h3>
              <div className="mt-3 space-y-2.5">
                <button
                  type="button"
                  onClick={() => handleNavigate('Resume')}
                  className="flex w-full items-center justify-between rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-3.5 py-2.5 text-left text-sm transition hover:border-[var(--cl-accent)]"
                >
                  <span className="flex items-center gap-2.5 font-medium text-[var(--cl-text)]">
                    <FileText className="h-4 w-4 text-[var(--cl-accent)]" aria-hidden="true" />
                    <span>Review or update résumé</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-[var(--cl-muted)]" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('Jobs')}
                  className="flex w-full items-center justify-between rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-3.5 py-2.5 text-left text-sm transition hover:border-[var(--cl-accent)]"
                >
                  <span className="flex items-center gap-2.5 font-medium text-[var(--cl-text)]">
                    <Briefcase className="h-4 w-4 text-[var(--cl-accent)]" aria-hidden="true" />
                    <span>Compare roles & skill evidence</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-[var(--cl-muted)]" aria-hidden="true" />
                </button>
              </div>
            </section>
          </div>
        </>
      ) : (
        <>
          {/* New-user / unauthenticated honest state — immediate first-viewport work */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-6">
            <h2 className="text-xl font-semibold tracking-tight text-[var(--cl-text)] sm:text-2xl">
              Prepare for your next role with real evidence
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm text-[var(--cl-muted)]">
              Start by uploading your résumé or choosing a target role to compare requirements
              side-by-side and launch focused interview practice.
            </p>

            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => handleNavigate('Resume')}
                className="inline-flex items-center gap-2 rounded-[var(--radius-md)] bg-[var(--cl-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)]"
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                <span>Add your résumé</span>
              </button>

              <button
                type="button"
                onClick={() => handleNavigate('Jobs')}
                className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface-soft)] px-4 py-2.5 text-sm font-medium text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
              >
                <Briefcase className="h-4 w-4 text-[var(--cl-accent)]" aria-hidden="true" />
                <span>Choose a target role</span>
              </button>

              {!isAuthenticated && (
                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-transparent px-4 py-2.5 text-sm font-medium text-[var(--cl-text-soft)] transition hover:border-[var(--cl-accent)] hover:text-[var(--cl-text)]"
                >
                  <LogIn className="h-4 w-4 text-[var(--cl-accent)]" aria-hidden="true" />
                  <span>Sign in</span>
                </button>
              )}
            </div>
          </section>

          <section className="grid gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => handleNavigate('Resume')}
              className="flex flex-col items-start rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-4 text-left transition hover:border-[var(--cl-accent)]"
            >
              <span className="text-xs font-semibold text-[var(--cl-accent)]">1. Résumé</span>
              <span className="mt-1 text-sm font-semibold text-[var(--cl-text)]">
                Extract & verify skills
              </span>
              <span className="mt-0.5 text-xs text-[var(--cl-muted)]">
                Review each detected fact before matching roles.
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('Jobs')}
              className="flex flex-col items-start rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-4 text-left transition hover:border-[var(--cl-accent)]"
            >
              <span className="text-xs font-semibold text-[var(--cl-accent)]">2. Roles</span>
              <span className="mt-1 text-sm font-semibold text-[var(--cl-text)]">
                Compare requirements
              </span>
              <span className="mt-0.5 text-xs text-[var(--cl-muted)]">
                Inspect supporting quotes alongside role criteria.
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('Interviews')}
              className="flex flex-col items-start rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-4 text-left transition hover:border-[var(--cl-accent)]"
            >
              <span className="text-xs font-semibold text-[var(--cl-accent)]">3. Practice</span>
              <span className="mt-1 text-sm font-semibold text-[var(--cl-text)]">
                Mock interview & review
              </span>
              <span className="mt-0.5 text-xs text-[var(--cl-muted)]">
                Answer by typing or speaking and inspect scorecard evidence.
              </span>
            </button>
          </section>
        </>
      )}

      {/* Quiet audience preference selector moved out of top hero */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-4 py-3">
        <div>
          <p className="text-xs font-medium text-[var(--cl-text)]">
            Track focus preference
          </p>
          <p className="text-xs text-[var(--cl-muted)]">
            Tailors role defaults between campus placements and experienced roles.
          </p>
        </div>
        <div
          role="group"
          aria-label="Track focus preference"
          className="inline-flex rounded-[var(--radius-sm)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-1"
        >
          <button
            type="button"
            onClick={() => setAudiencePreference('student')}
            aria-pressed={audiencePreference === 'student'}
            className={[
              'rounded px-3 py-1 text-xs font-medium transition',
              audiencePreference === 'student'
                ? 'bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)]'
                : 'text-[var(--cl-muted)] hover:text-[var(--cl-text)]',
            ].join(' ')}
          >
            Student & Fresher
          </button>
          <button
            type="button"
            onClick={() => setAudiencePreference('professional')}
            aria-pressed={audiencePreference === 'professional'}
            className={[
              'rounded px-3 py-1 text-xs font-medium transition',
              audiencePreference === 'professional'
                ? 'bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)]'
                : 'text-[var(--cl-muted)] hover:text-[var(--cl-text)]',
            ].join(' ')}
          >
            Professional
          </button>
        </div>
      </section>
    </div>
  )
}
