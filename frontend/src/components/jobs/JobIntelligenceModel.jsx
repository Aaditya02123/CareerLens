import { ArrowUpRight, LoaderCircle, Map as MapIcon, Mic, Sparkles } from 'lucide-react'
import JobDescription from './JobDescription'
import JobPhases from './JobPhases'
import { careerEvidence } from '../../services/api/resumes'
import { jobRequest } from '../../services/api/jobs'
import { useCallback, useEffect, useRef, useState } from 'react'

import { fetchSkillGap } from '../../services/api/skillGap'
import SkillGapSection from './SkillGapSection'

const roadmapButton = 'cv6-btn min-h-11 w-full px-5 py-3 text-sm sm:w-auto focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--cl-accent)]'

function formatScore(score) {
  if (typeof score !== 'number') return '—'
  return `${Math.round(score * 100)}%`
}

function ScoreCard({ label, score, accent = false }) {
  return (
    <div className="rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] p-4">
      <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[var(--cl-faint)]">
        {label}
      </p>

      <p
        className={[
          'mt-2 text-xl font-medium',
          accent ? 'text-[var(--cl-accent)]' : 'text-[var(--cl-text)]',
        ].join(' ')}
      >
        {formatScore(score)}
      </p>
    </div>
  )
}

function SkillList({ title, skills, tone = 'normal' }) {
  if (!Array.isArray(skills) || skills.length === 0) return null

  const missing = tone === 'missing'

  return (
    <div>
      <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--cl-faint)]">
        {title}
      </p>

      <div className="flex flex-wrap gap-2">
        {skills.map((skill) => (
          <span
            key={`${title}-${skill}`}
            className={[
              'rounded-md border px-2.5 py-1 text-[11px]',
              missing
                ? 'border-[var(--cl-border)] bg-[var(--cl-surface-muted)] text-[var(--cl-muted)]'
                : 'border-[var(--cl-border)] bg-[var(--cl-surface-soft)] text-[var(--cl-text-soft)]',
            ].join(' ')}
          >
            {missing ? '⚠ ' : '✓ '}
            {skill}
          </span>
        ))}
      </div>
    </div>
  )
}

function truncateExcerpt(value, maxLength = 240) {
  if (typeof value !== 'string') return ''

  const text = value.replace(/\s+/g, ' ').trim()

  if (text.length <= maxLength) return text

  const shortened = text.slice(0, maxLength)
  const boundary = shortened.lastIndexOf(' ')
  const safeText = boundary > 80 ? shortened.slice(0, boundary) : shortened

  return `${safeText.trim()}...`
}

function SkillProof({ resumeId, jobId, evidence = [], preferred }) {
  const [summaries, setSummaries] = useState(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const skills = new Map()
  for (const item of evidence) {
    if (!item?.skill) continue
    const key = item.skill.toLowerCase()
    const group = skills.get(key) || { skill: item.skill, sources: new Set() }
    group.sources.add(item.source_type)
    skills.set(key, group)
  }

  async function load() {
    if (loading || summaries || !resumeId || !skills.size) return
    setLoading(true)
    setFailed(false)
    try {
      setSummaries(await jobRequest(`/matching/resumes/${resumeId}/jobs/${jobId}/skill-proof`, undefined, 'GET'))
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  return (
    <details className="rounded-xl border border-[var(--cl-border)] p-4"
      onToggle={event => { if (event.currentTarget.open) load() }}>
      <summary className="cursor-pointer text-sm font-semibold">Résumé evidence by skill ({skills.size})</summary>
      <div aria-live="polite" className="mt-2 divide-y divide-[var(--cl-border)]">
        {Array.from(skills.values()).map(({ skill, sources }) => (
          <div key={skill} className="py-3">
            <h4 className="text-sm font-semibold text-[var(--cl-text)]">{skill}</h4>
            <p className="mt-1 text-sm leading-6 text-[var(--cl-text-soft)]">
              {summaries?.[skill] || (sources.size === 1 && sources.has('skill')
                ? 'Listed in your technical skills.'
                : 'Mentioned in your ' + [...sources].map(type => ({
                    project: 'projects', experience: 'work experience', skill: 'skills',
                    education: 'education', certification: 'certifications',
                  })[type] || 'résumé').join(' and ') + '.')}
            </p>
          </div>
        ))}
        {!skills.size && <p>No matching résumé excerpts were found.</p>}
        {loading && <p className="pt-2 text-xs">Summarizing your work…</p>}
        {failed && <button type="button" className="pt-2 text-xs underline" onClick={load}>Retry AI summaries</button>}
      </div>
      <SkillList title="Matched preferred skills" skills={preferred} />
    </details>
  )
}

function AiSection({ explanation, aiExplanation, aiLoading, aiError, onRetryAi }) {
  const matched = explanation.matched_required_skills || []
  const gaps = explanation.missing_required_skills || []
  const total = matched.length + gaps.length
  const generated = aiExplanation?.origin !== 'evidence' && aiExplanation?.why_it_fits
  return (
    <section className="cv6-cyan-field rounded-xl p-4 text-sm leading-6">
      <h3 className="text-lg font-semibold">Why it fits</h3>
      <p className="mt-1">
        {total ? `Your résumé matches ${matched.length} of ${total} required skills.` : 'No required skills were listed. The match uses résumé and job description similarity.'}
        {matched.length > 0 && ' Matched skills include ' + matched.slice(0, 4).join(', ') + '.'}
        {gaps.length > 0 && ' Check the skill gap for ' + gaps.slice(0, 3).join(', ') + '.'}
      </p>
      <div role="status">
        {generated && <p className="mt-2"><strong>AI insight · </strong>{generated}</p>}
        {aiLoading && <p className="mt-2 text-xs">Checking supporting résumé evidence…</p>}
        {!aiLoading && (aiError || !generated) && <button type="button" onClick={onRetryAi}
          className="mt-2 text-xs font-semibold underline">AI insight unavailable · Retry</button>}
      </div>
    </section>
  )
}

export default function JobIntelligenceModel({
  job,
  explanation,
  loading,
  error,
  aiExplanation,
  aiLoading,
  aiError,
  onRetryAi,
  activeResume,
  onPracticeRole,
  onRoadmap,
  onClose,
}) {
  const closeButtonRef = useRef(null)
  const closeHandlerRef = useRef(onClose)
  const skillGapRequestIdRef = useRef(0)

  const [targetStatus,setTargetStatus]=useState('')
  const [skillGap, setSkillGap] = useState(null)
  const [skillGapLoading, setSkillGapLoading] = useState(false)
  const [skillGapError, setSkillGapError] = useState('')

  const [tab, setTab] = useState(0)
  const [phases, setPhases] = useState(null)
  const [saving, setSaving] = useState(false)
  const [planError, setPlanError] = useState('')
  const jobId = job?.id
  const resumeId = explanation?.resume_id

  useEffect(() => {
    closeHandlerRef.current = onClose
  }, [onClose])

  const loadSkillGap = useCallback(
    async (requestResumeId, requestJobId, requestId) => {
      try {
        const result = await fetchSkillGap(
          requestResumeId,
          requestJobId,
        )

        if (requestId !== skillGapRequestIdRef.current) {
          return
        }

        setSkillGap(result)
      } catch (requestError) {
        if (requestId !== skillGapRequestIdRef.current) {
          return
        }

        setSkillGapError(
          requestError?.message ||
            'CareerLens could not load skill-gap analysis.',
        )
      } finally {
        if (requestId === skillGapRequestIdRef.current) {
          setSkillGapLoading(false)
        }
      }
    },
    [],
  )

  useEffect(() => {
    const requestId = ++skillGapRequestIdRef.current

    if (!jobId || !resumeId) {
      setSkillGap(null)
      setSkillGapLoading(false)
      setSkillGapError('')
      return undefined
    }

    setSkillGap(null)
    setSkillGapLoading(true)
    setSkillGapError('')

    void loadSkillGap(
      resumeId,
      jobId,
      requestId,
    )

    return () => {
      skillGapRequestIdRef.current += 1
    }
  }, [jobId, resumeId, loadSkillGap])

  const handleRetrySkillGap = useCallback(() => {
    if (!jobId || !resumeId) {
      return
    }

    const requestId = ++skillGapRequestIdRef.current

    setSkillGap(null)
    setSkillGapLoading(true)
    setSkillGapError('')

    void loadSkillGap(
      resumeId,
      jobId,
      requestId,
    )
  }, [jobId, resumeId, loadSkillGap])

  useEffect(() => {
    if (!jobId) return undefined

    const previousActiveElement = document.activeElement

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        closeHandlerRef.current?.()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    document.body.style.overflow = 'hidden'
    closeButtonRef.current?.focus()

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = ''

      if (previousActiveElement instanceof HTMLElement) {
        previousActiveElement.focus()
      }
    }
  }, [jobId])

  if (!job) return null

  async function savePlan() {
    setSaving(true)
    setPlanError('')
    try {
      setPhases(await jobRequest(`/jobs/${jobId}/plan/resumes/${resumeId}`, {}))
    } catch (e) {
      setPlanError(e.message)
    } finally {
      setSaving(false)
    }
  }

  const dialogTitleId = `job-intelligence-title-${job.id}`

  return (
    <div className="fixed inset-0 z-50 bg-black/65">
      <button
        type="button"
        className="absolute inset-0 h-full w-full cursor-default"
        aria-label="Close job intelligence"
        onClick={onClose}
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialogTitleId}
        className="cl-scrollbar relative ml-auto flex h-full w-full flex-col overflow-y-auto border-l border-[var(--cl-border)] bg-[var(--cl-bg-elevated)] shadow-2xl lg:w-[94vw] lg:max-w-[1280px]"
      >
        <header className="sticky top-0 z-10 border-b border-[var(--cl-border)] bg-[var(--cl-bg-elevated)]/95 px-5 py-3 backdrop-blur-xs sm:px-7">
          <div className="flex items-start justify-between gap-5">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--cl-accent)]">
                Job intelligence
              </p>

              <h2
                id={dialogTitleId}
                className="mt-2 truncate text-2xl font-medium tracking-[-0.03em] text-[var(--cl-text)]"
              >
                {job.title}
              </h2>

              <p className="mt-1 text-sm text-[var(--cl-muted)]">
                {job.company || 'Company not specified'}
                {job.location ? ` · ${job.location}` : ''}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {activeResume && <button type="button" className="account-action" disabled={targetStatus==='Saving...'} onClick={async()=>{
                  setTargetStatus('Saving...')
                  try {
                    await careerEvidence({resume_id:activeResume.id,target:job.id})
                    setTargetStatus('Target saved for roadmap and interviews.')
                  } catch(err) {setTargetStatus(err.message)}
                }}>Set as career target</button>}
                {targetStatus && <span role="status">{targetStatus}</span>}
                {job.source && (
                  <span className="rounded-full border border-[var(--cl-border)] px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] text-[var(--cl-muted)]">
                    {job.source}
                  </span>
                )}

                {/^https?:\/\//i.test(job.source_url) && (
                  <a
                    href={job.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-medium text-[var(--cl-accent)] underline-offset-4 hover:underline"
                  >
                    Open original job →
                  </a>
                )}
              </div>
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="shrink-0 rounded-lg px-2 py-1 text-xl text-[var(--cl-muted)] transition hover:bg-white/5 hover:text-[var(--cl-text)]"
              aria-label="Close job intelligence"
            >
              ×
            </button>
          </div>
        </header>

        <div className="space-y-4 px-5 py-4 sm:px-7">
          {loading ? (
            <div
              className="space-y-4"
              aria-live="polite"
              aria-label="Loading match intelligence"
            >
              <div className="h-28 animate-pulse rounded-xl bg-[var(--cl-surface-muted)]" />
              <div className="h-36 animate-pulse rounded-xl bg-[var(--cl-surface-muted)]" />
              <div className="h-48 animate-pulse rounded-xl bg-[var(--cl-surface-muted)]" />
            </div>
          ) : error ? (
            <div
              className="rounded-xl border border-[var(--cl-danger)]/35 bg-[var(--cl-danger-soft)] p-5"
              role="alert"
            >
              <p className="text-sm font-medium text-[var(--cl-danger)]">
                Could not load match intelligence.
              </p>

              <p className="mt-2 text-sm leading-6 text-[var(--cl-text-soft)]">
                {error}
              </p>
            </div>
          ) : explanation ? (
            <>
              <div role="tablist" aria-label="Job intelligence" className="flex flex-wrap gap-4">
                {['Overview & proof', 'Skill gap', 'Job roadmap'].map((label, index) => (
                  <button type="button" role="tab" key={label} aria-selected={tab === index}
                    tabIndex={tab === index ? 0 : -1}
                    className="border-b-2 border-transparent py-2 text-sm aria-selected:border-current aria-selected:font-semibold"
                    onClick={() => setTab(index)} onKeyDown={e => {
                      const next = { ArrowRight: (index + 1) % 3, ArrowLeft: (index + 2) % 3, Home: 0, End: 2 }[e.key]
                      if (next === undefined) return
                      e.preventDefault()
                      setTab(next)
                      e.currentTarget.parentElement.children[next].focus()
                    }}>{label}</button>
                ))}
              </div>
              <div role="tabpanel" aria-label="Overview & proof" hidden={tab !== 0} tabIndex={0}>
                <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <ScoreCard
                    label="Overall match"
                    score={explanation.hybrid_score}
                    accent
                  />

                  <ScoreCard
                    label="Required skills"
                    score={explanation.required_skill_score}
                  />

                  <ScoreCard
                    label="Preferred skills"
                    score={explanation.preferred_skill_score}
                  />

                  <ScoreCard
                    label="Semantic alignment"
                    score={explanation.semantic_score}
                  />
                </div>
                <div className="grid items-start gap-4 lg:grid-cols-2">
                  <div className="order-2 lg:order-1"><JobDescription job={job} /></div>
                  <div className="order-1 min-w-0 space-y-3 lg:order-2">
                    <AiSection explanation={explanation} aiExplanation={aiExplanation}
                      aiLoading={aiLoading} aiError={aiError} onRetryAi={onRetryAi} />
                    {explanation.evidence?.filter(e => ['experience', 'project'].includes(e.source_type)).slice(0, 1).map(e =>
                      <div key={e.skill} className="rounded-xl border border-[var(--cl-border)] p-4 text-sm leading-6">
                        <strong>Résumé tip · {e.skill}</strong>
                        <p>Highlight this {e.source_type} when describing your {e.skill} work.</p>
                        <q className="mt-1 line-clamp-3 text-[var(--cl-muted)]">{e.excerpt}</q>
                      </div>)}


              {/* Side-by-side Role requires | Your résumé says | Supporting quote */}
              {(explanation.matched_required_skills?.length > 0 ||
                explanation.missing_required_skills?.length > 0) && (
                <details className="rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-4">
                  <summary className="cursor-pointer text-sm font-semibold">
                    Requirement comparison
                  </summary>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--cl-border)] text-[var(--cl-muted)]">
                          <th className="py-2 pr-3 font-semibold">Role requires</th>
                          <th className="py-2 pr-3 font-semibold">Your résumé says</th>
                          <th className="py-2 font-semibold">Supporting quote</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--cl-border)]">
                        {(explanation.matched_required_skills || []).map((skill) => {
                          const matches = explanation.evidence?.filter(
                            item => item.skill.toLowerCase() === skill.toLowerCase(),
                          ) || []
                          const quoteItem = matches.find(item => item.source_type === 'experience') ||
                            matches.find(item => item.source_type === 'project') || matches[0]
                          const quoteText = quoteItem?.excerpt
                            ? truncateExcerpt(quoteItem.excerpt, 140)
                            : 'Listed in resume skills'
                          return (
                            <tr key={`req-matched-${skill}`}>
                              <td className="py-2.5 pr-3 font-medium text-[var(--cl-text)]">
                                {skill}
                              </td>
                              <td className="py-2.5 pr-3 font-medium text-[var(--cl-success)]">
                                Evidenced
                              </td>
                              <td className="py-2.5 text-[var(--cl-text-soft)]">
                                “{quoteText}”
                              </td>
                            </tr>
                          )
                        })}
                        {(explanation.missing_required_skills || []).map((skill) => (
                          <tr key={`req-gap-${skill}`}>
                            <td className="py-2.5 pr-3 font-medium text-[var(--cl-text)]">
                              {skill}
                            </td>
                            <td className="py-2.5 pr-3 font-medium text-[var(--cl-warning)]">
                              Not detected
                            </td>
                            <td className="py-2.5 text-[var(--cl-muted)]">
                              No direct quote found in uploaded résumé
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}

                    <SkillProof resumeId={resumeId} jobId={jobId} evidence={explanation.evidence}
                      preferred={explanation.matched_preferred_skills} />
                  </div>
                </div>
              </div>
              <div role="tabpanel" aria-label="Skill gap" hidden={tab !== 1} tabIndex={0}>
              <SkillGapSection
                data={skillGap}
                loading={skillGapLoading}
                error={skillGapError}
                onRetry={handleRetrySkillGap}
              />

              </div>
              <div role="tabpanel" aria-label="Job roadmap" hidden={tab !== 2} tabIndex={0}>
                <div className="space-y-4 text-sm">
                  {phases ? <JobPhases phases={phases} /> : <>
                    <h3 className="text-lg font-semibold">Build a plan for {job.title}</h3>
                    <p>{skillGap?.missing?.map(i => i.skill).join(', ') || 'Start with the role requirements.'}</p>
                    <p>Generate study topics, a portfolio project and interview questions for this opening.</p>
                  </>}
                  {planError && <p role="alert">{planError}</p>}
                  <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-center">
                    <button
                      type="button"
                      className={`${roadmapButton} cv6-btn--dark`}
                      disabled={saving}
                      aria-busy={saving}
                      onClick={phases ? () => onRoadmap?.(job.id) : savePlan}
                    >
                      {saving ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                        : phases ? <MapIcon aria-hidden="true" className="size-4" />
                          : <Sparkles aria-hidden="true" className="size-4" />}
                      <span aria-live="polite">
                        {saving ? 'Building roadmap…' : phases ? 'Open saved roadmap' : 'Build and save roadmap'}
                      </span>
                    </button>
                    {onPracticeRole && (
                      <button
                        type="button"
                        className={`${roadmapButton} cv6-btn--light`}
                        onClick={() => onPracticeRole(job.id)}
                      >
                        <Mic aria-hidden="true" className="size-4" />
                        Mock interview for this job
                        <ArrowUpRight aria-hidden="true" className="size-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            onPracticeRole && job?.id ? (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onPracticeRole(job.id)
                    onClose?.()
                  }}
                  className="inline-flex items-center gap-2 cv6-btn cv6-btn--dark bg-[var(--cl-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)]"
                >
                  Practice for this role →
                </button>
              </div>
            ) : null
          )}
        </div>
      </aside>
    </div>
  )
}