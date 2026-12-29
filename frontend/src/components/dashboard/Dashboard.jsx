import { useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  FileText,
  LogIn,
  MessageSquare,
  Sparkles,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { fetchResumeInterviewSessions } from '../../services/api/interviewEvaluation'
import { fetchJobs, fetchRankedJobs } from '../../services/api/jobs'
import { fetchUserResumes } from '../../services/api/resumes'
import FeatureStepper from '../editorial/FeatureStepper'
import HeroStage from '../editorial/HeroStage'
import WaveBars from '../editorial/WaveBars'

function formatShortDate(value) {
  if (!value) return 'Recent'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Recent'
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
}

const WORKFLOW_CARDS = [
  {
    step: '1. Résumé',
    section: 'Resume',
    title: 'Extract & verify skills',
    blurb: 'Review each detected fact before matching roles.',
    cta: 'Upload résumé',
  },
  {
    step: '2. Roles',
    section: 'Jobs',
    title: 'Compare requirements',
    blurb: 'Inspect supporting quotes alongside role criteria.',
    cta: 'Explore roles',
  },
  {
    step: '3. Practice',
    section: 'Interviews',
    title: 'Mock interview & review',
    blurb: 'Answer by typing or speaking and inspect scorecard evidence.',
    cta: 'Start practice',
  },
]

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
        const activeResume = sortedResumes.find(r=>r.profile) || sortedResumes[0] || null

        if (activeResume?.id) {
          const [rankedResult, sessionsResult] = await Promise.allSettled([
            fetchRankedJobs(activeResume.id, 1),
            fetchResumeInterviewSessions(activeResume.id),
          ])
          if (cancelled) return

          if (activeResume.profile?.target) {
            setTopRole({job_id:activeResume.profile.target,title:activeResume.profile.title, company:activeResume.profile.company})
          } else if (rankedResult.status === 'fulfilled') {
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
    return resumes.find(r=>r.profile) || resumes.toSorted(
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
      <div className="space-y-6 py-4">
        <div className="h-64 animate-pulse rounded-3xl border border-[var(--cl-border)] bg-[var(--cl-surface)]" />
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="h-56 animate-pulse rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)]" />
          <div className="h-56 animate-pulse rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)]" />
          <div className="h-56 animate-pulse rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)]" />
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-14 lg:space-y-20">
      {isReturningUser ? (
        <>
          {/* Returning-User Obsidian Spotlight Command Hero */}
          <section className="cv6-spotlight-card p-7 sm:p-10 lg:p-12">
            <img
              src="/assets/careerlens/orbital-rings.svg"
              alt=""
              aria-hidden="true"
              decoding="async"
              className="cv6-contour-spin -top-36 -right-32 h-[540px] w-[540px]"
            />

            <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-2xl space-y-3">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8AE9FF]/35 bg-[#8AE9FF]/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8AE9FF]">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    Active preparation
                  </span>
                  <WaveBars bars={5} color="#8AE9FF" />
                </div>

                <h2 className="font-display text-3xl leading-[1.12] text-white sm:text-5xl">
                  {topRole?.title || 'Select your next target role'}
                </h2>
                <p className="text-sm text-white/70 sm:text-base">
                  Resume:{' '}
                  <span className="font-medium text-white">
                    {latestResume.original_filename || `Resume #${latestResume.id}`}
                  </span>
                  {topRole?.company ? ` · ${topRole.company}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() =>
                    handleNavigate('Interviews', {
                      jobId: topRole?.job_id ?? topRole?.id ?? null,
                    })
                  }
                  className="cv6-btn cv6-btn--cyan px-6 py-3.5 text-sm"
                >
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  <span>Resume practice</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('Roadmap')}
                  className="cv6-btn cv6-btn--ghost-dark px-6 py-3.5 text-sm"
                >
                  <BookOpen className="h-4 w-4 text-[#8AE9FF]" aria-hidden="true" />
                  <span>Continue learning</span>
                </button>
              </div>
            </div>
          </section>

          {/* Recent interview sessions & workspace shortcuts */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-3xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-6 shadow-[var(--shadow-soft)] sm:p-8 lg:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-2xl text-[var(--cl-text)]">
                  Recent sessions
                </h3>
                <button
                  type="button"
                  onClick={() => handleNavigate('Interviews')}
                  className="cv6-nav-link text-xs font-semibold text-[var(--cl-text)]"
                >
                  Open interviews
                </button>
              </div>

              {recentSessions.length > 0 ? (
                <ul className="mt-5 divide-y divide-[var(--cl-border)]">
                  {recentSessions.map((session) => (
                    <li
                      key={session.session_id || session.id}
                      className="flex items-center justify-between gap-3 py-4 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[var(--cl-text)]">
                          {session.target_role || 'Mock Interview Session'}
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--cl-muted)]">
                          {formatShortDate(session.created_at)} ·{' '}
                          {session.status || 'In progress'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleNavigate('Interviews')}
                        className="cv6-btn cv6-btn--light shrink-0 px-4 py-2 text-xs"
                      >
                        Review
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 text-sm text-[var(--cl-muted)]">
                  No interview sessions recorded for this resume yet. Start a typed or spoken
                  practice round above.
                </p>
              )}
            </section>

            <section className="rounded-3xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-6 shadow-[var(--shadow-soft)] sm:p-8 lg:col-span-5">
              <h3 className="font-display text-2xl text-[var(--cl-text)]">
                Workspace shortcuts
              </h3>
              <div className="mt-5 space-y-3">
                <button
                  type="button"
                  onClick={() => handleNavigate('Resume')}
                  className="flex w-full items-center justify-between rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-4 py-3.5 text-left text-sm transition hover:border-[var(--cl-border-strong)] hover:bg-[var(--cl-card-hover)]"
                >
                  <span className="flex items-center gap-3 font-medium text-[var(--cl-text)]">
                    <FileText className="h-4 w-4 text-[var(--cl-text)]" aria-hidden="true" />
                    <span>Review or update résumé</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-[var(--cl-muted)]" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('Jobs')}
                  className="flex w-full items-center justify-between rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-4 py-3.5 text-left text-sm transition hover:border-[var(--cl-border-strong)] hover:bg-[var(--cl-card-hover)]"
                >
                  <span className="flex items-center gap-3 font-medium text-[var(--cl-text)]">
                    <Briefcase className="h-4 w-4 text-[var(--cl-text)]" aria-hidden="true" />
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
          {/* Editorial Split Hero + Kinetic Floating Voice/Dialogue Stage */}
          <section className="grid items-center gap-10 py-2 lg:grid-cols-12 lg:gap-12 lg:py-8">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-6 lg:col-span-6"
            >
              <span className="inline-flex items-center gap-2 rounded-full border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-3.5 py-1.5 text-xs font-medium text-[var(--cl-text-soft)]">
                <span className="h-2 w-2 rounded-full bg-[#20D761]" aria-hidden="true" />
                Evidence-backed career intelligence
              </span>

              <h2 className="font-display text-4xl leading-[1.08] text-[var(--cl-text)] sm:text-5xl lg:text-[3.5rem]">
                Prepare for your next role with real evidence
              </h2>

              <p className="max-w-xl text-base leading-relaxed text-[var(--cl-muted)]">
                Start by uploading your résumé or choosing a target role to compare requirements
                side-by-side and launch focused interview practice.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => handleNavigate('Resume')}
                  className="cv6-btn cv6-btn--dark px-6 py-3.5 text-sm"
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  <span>Add your résumé</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleNavigate('Jobs')}
                  className="cv6-btn cv6-btn--light px-6 py-3.5 text-sm"
                >
                  <Briefcase className="h-4 w-4" aria-hidden="true" />
                  <span>Choose a target role</span>
                </button>

                {!isAuthenticated && (
                  <button
                    type="button"
                    onClick={() => openAuthModal('login')}
                    className="cv6-btn cv6-btn--light px-5 py-3.5 text-sm"
                  >
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                    <span>Sign in</span>
                  </button>
                )}
              </div>
            </motion.div>

            <div className="lg:col-span-6">
              <HeroStage />
            </div>
          </section>

          {/* Tall Obsidian Role Cards with Spinning Orbital Rings & Hover-Reveal CTAs */}
          <section className="space-y-6">
            <div className="text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--cl-muted)]">
                Three-Stage Pipeline
              </p>
              <h2 className="font-display mt-2 text-3xl text-[var(--cl-text)] sm:text-4xl">
                Choose where to begin
              </h2>
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              {WORKFLOW_CARDS.map((card, idx) => (
                <motion.button
                  key={card.section}
                  type="button"
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.55,
                    delay: 0.08 * idx,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  onClick={() => handleNavigate(card.section)}
                  className="cv6-spotlight-card cv6-spotlight-card--interactive cv6-role-card flex min-w-0 flex-col items-center gap-4 p-5 text-center"
                >
                  <img
                    src="/assets/careerlens/orbital-rings.svg"
                    alt=""
                    aria-hidden="true"
                    decoding="async"
                    className="cv6-contour-spin -top-24 left-1/2 h-[380px] w-[380px] -translate-x-1/2"
                  />

                  <span className="mb-auto self-start rounded-full border border-[#8AE9FF]/30 bg-[#8AE9FF]/10 px-3 py-1 text-[11px] font-semibold text-[#8AE9FF]">
                    {card.step}
                  </span>

                  <div className="cv6-role-content flex w-full flex-col items-center [overflow-wrap:anywhere]">
                    <span className="font-display text-xl text-white">
                      {card.title}
                    </span>
                    <span className="mt-2 max-w-[240px] text-xs leading-relaxed text-white/65">
                      {card.blurb}
                    </span>
                  </div>

                  <span className="cv6-role-cta cv6-btn cv6-btn--ghost-dark pointer-events-none px-4 py-1.5 text-xs">
                    {card.cta} →
                  </span>
                </motion.button>
              ))}
            </div>
          </section>
        </>
      )}

      {/* Interactive Split Feature Stepper */}
      <FeatureStepper onNavigate={handleNavigate} />

      {/* Quiet audience preference selector */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] px-6 py-5 shadow-xs">
        <div>
          <p className="text-sm font-semibold text-[var(--cl-text)]">
            Track focus preference
          </p>
          <p className="text-xs text-[var(--cl-muted)]">
            Tailors role defaults between campus placements and experienced roles.
          </p>
        </div>
        <div
          role="group"
          aria-label="Track focus preference"
          className="inline-flex rounded-full border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-1"
        >
          <button
            type="button"
            onClick={() => setAudiencePreference('student')}
            aria-pressed={audiencePreference === 'student'}
            className={[
              'rounded-full px-4 py-1.5 text-xs font-medium transition',
              audiencePreference === 'student'
                ? 'bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)] shadow-xs'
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
              'rounded-full px-4 py-1.5 text-xs font-medium transition',
              audiencePreference === 'professional'
                ? 'bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)] shadow-xs'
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
