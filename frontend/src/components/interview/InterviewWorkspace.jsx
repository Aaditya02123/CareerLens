import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Video,
  BarChart3,
  Sparkles,
  FileText,
  CheckCircle2,
  ChevronRight,
  Play,
  RotateCcw,
  AlertCircle,
  Briefcase,
  ArrowRight,
  HelpCircle,
} from 'lucide-react'

import {
  evaluateInterviewAnswer,
  fetchInterviewExecutionSession,
  fetchInterviewScorecard,
  quickStartResumeInterview,
  fetchResumeInterviewSessions,
} from '../../services/api/interviewEvaluation'
import { fetchUserResumes, fetchResumeAnalysis } from '../../services/api/resumes'
import InterviewScorecard from './scorecard/InterviewScorecard'
import HardwareCheckScreen from './HardwareCheckScreen'
import LiveInterviewRoom from './LiveInterviewRoom'

function isValidSessionId(value) {
  return /^\d+$/.test(String(value).trim()) && Number(value) > 0
}

const TARGET_ROLE_OPTIONS = [
  'Full Stack Engineer',
  'Backend Developer (Python/FastAPI)',
  'Frontend Developer (React)',
  'AI / ML Engineer',
  'Data Engineer',
]

export default function InterviewWorkspace({ defaultTab = 'review' }) {
  const [workspaceTab, setWorkspaceTab] = useState(defaultTab) // 'take' | 'review'
  const [interviewStage, setInterviewStage] = useState('setup') // 'setup' | 'check' | 'room'
  const [interviewMode, setInterviewMode] = useState('practice')
  const [liveStream, setLiveStream] = useState(null)
  const [registeredFace, setRegisteredFace] = useState(null)

  // Resumes and Grounding
  const [resumes, setResumes] = useState([])
  const [resumesLoading, setResumesLoading] = useState(false)
  const [selectedResumeId, setSelectedResumeId] = useState(null)
  const [selectedResumeAnalysis, setSelectedResumeAnalysis] = useState(null)
  const [analysisLoading, setAnalysisLoading] = useState(false)
  const [resumeSessions, setResumeSessions] = useState([])

  // Interview Configuration
  const [targetRole, setTargetRole] = useState('Full Stack Engineer')
  const [isCustomRole, setIsCustomRole] = useState(false)
  const [customRoleInput, setCustomRoleInput] = useState('')
  const [questionCount, setQuestionCount] = useState(5)
  const [durationMinutes, setDurationMinutes] = useState(25)
  const [generatingSession, setGeneratingSession] = useState(false)
  const [generateError, setGenerateError] = useState('')

  // Manual Session Input (Accordion)
  const [showManualInput, setShowManualInput] = useState(false)
  const [sessionIdInput, setSessionIdInput] = useState('')
  const [activeSessionId, setActiveSessionId] = useState(null)

  // Loaded Session & Scorecard
  const [session, setSession] = useState(null)
  const [scorecard, setScorecard] = useState(null)
  const [sessionLoading, setSessionLoading] = useState(false)
  const [scorecardLoading, setScorecardLoading] = useState(false)
  const [sessionError, setSessionError] = useState('')
  const [scorecardError, setScorecardError] = useState('')
  const [validationError, setValidationError] = useState('')
  const [expandedId, setExpandedId] = useState(null)
  const [evaluatingAnswerId, setEvaluatingAnswerId] = useState(null)
  const [evaluationErrors, setEvaluationErrors] = useState({})
  const requestIdRef = useRef(0)

  // 1. Fetch user resumes on mount
  useEffect(() => {
    let isMounted = true
    setResumesLoading(true)

    fetchUserResumes()
      .then((data) => {
        if (!isMounted) return
        const list = Array.isArray(data) ? data : data?.items || []
        setResumes(list)
        if (list.length > 0 && !selectedResumeId) {
          setSelectedResumeId(list[0].id)
        }
      })
      .catch(() => {
        if (!isMounted) return
        setResumes([])
      })
      .finally(() => {
        if (isMounted) setResumesLoading(false)
      })

    return () => {
      isMounted = false
    }
  }, [selectedResumeId])

  // 2. Fetch analysis and past sessions whenever selectedResumeId changes
  useEffect(() => {
    if (!selectedResumeId) return
    const activeResume = resumes.find((r) => r.id === selectedResumeId)
    if (!activeResume) return

    let isMounted = true
    setAnalysisLoading(true)

    // Fetch analysis for extracted skills & projects preview
    fetchResumeAnalysis(activeResume.stored_filename)
      .then((analysis) => {
        if (isMounted) setSelectedResumeAnalysis(analysis)
      })
      .catch(() => {
        if (isMounted) setSelectedResumeAnalysis(null)
      })
      .finally(() => {
        if (isMounted) setAnalysisLoading(false)
      })

    // Fetch past interview sessions for this resume
    fetchResumeInterviewSessions(selectedResumeId)
      .then((history) => {
        if (isMounted) setResumeSessions(history || [])
      })
      .catch(() => {
        if (isMounted) setResumeSessions([])
      })

    return () => {
      isMounted = false
    }
  }, [selectedResumeId, resumes])

  const loadScorecard = useCallback(async (sessionId, requestId) => {
    setScorecardLoading(true)
    setScorecardError('')

    try {
      const response = await fetchInterviewScorecard(sessionId)
      if (requestId !== requestIdRef.current) return
      setScorecard(response)
    } catch (error) {
      if (requestId !== requestIdRef.current) return
      setScorecard(null)
      setScorecardError(
        error?.message || 'CareerLens could not load this scorecard.',
      )
    } finally {
      if (requestId === requestIdRef.current) {
        setScorecardLoading(false)
      }
    }
  }, [])

  const loadSession = useCallback(async (sessionId) => {
    const requestId = ++requestIdRef.current
    setActiveSessionId(sessionId)
    setSession(null)
    setScorecard(null)
    setSessionError('')
    setScorecardError('')
    setEvaluationErrors({})
    setExpandedId(null)
    setSessionLoading(true)
    setScorecardLoading(true)

    void loadScorecard(sessionId, requestId)

    try {
      const response = await fetchInterviewExecutionSession(sessionId)
      if (requestId !== requestIdRef.current) return
      setSession(response)
      return response
    } catch (error) {
      if (requestId !== requestIdRef.current) return
      setSession(null)
      setSessionError(
        error?.message || 'CareerLens could not load this interview session.',
      )
      throw error
    } finally {
      if (requestId === requestIdRef.current) {
        setSessionLoading(false)
      }
    }
  }, [loadScorecard])

  // Handle Grounded AI Interview Launch
  async function handleStartGroundedInterview() {
    if (!selectedResumeId) {
      setGenerateError('Please select a resume to start your interview.')
      return
    }

    const finalRole = isCustomRole ? customRoleInput.trim() || 'Software Engineer' : targetRole
    setGeneratingSession(true)
    setGenerateError('')

    try {
      const startedSession = await quickStartResumeInterview(selectedResumeId, {
        target_role: finalRole,
        interview_type: 'mixed',
        difficulty: 'adaptive',
        duration_minutes: durationMinutes,
        question_count: questionCount,
      })

      setSession(startedSession)
      setActiveSessionId(startedSession.id)
      setInterviewStage('check') // Seamlessly proceed to hardware pre-check
    } catch (err) {
      setGenerateError(err?.message || 'Failed to start interview for this resume.')
    } finally {
      setGeneratingSession(false)
    }
  }

  // Handle Session ID Submit
  function handleSubmit(event) {
    event.preventDefault()
    const normalizedId = sessionIdInput.trim()

    if (!isValidSessionId(normalizedId)) {
      setValidationError('Enter a valid positive interview session ID.')
      return
    }

    setValidationError('')
    void loadSession(Number(normalizedId))
  }

  function handleRetry() {
    if (activeSessionId) {
      void loadSession(activeSessionId)
    }
  }

  function handleManualLiveTake(event) {
    event.preventDefault()
    const normalizedId = sessionIdInput.trim()

    if (!isValidSessionId(normalizedId)) {
      setValidationError('Enter a valid positive interview session ID.')
      return
    }

    setValidationError('')
    const numId = Number(normalizedId)
    void loadSession(numId).then(() => {
      setInterviewStage('check')
    })
  }

  function handleResumePastSession(pastSessionId) {
    void loadSession(pastSessionId).then(() => {
      setInterviewStage('check')
    })
  }

  function handleViewPastScorecard(pastSessionId) {
    setWorkspaceTab('review')
    setSessionIdInput(String(pastSessionId))
    void loadSession(pastSessionId)
  }

  const handleHardwarePassed = ({ mode, stream, registeredFace: faceProfile }) => {
    setInterviewMode(mode)
    setLiveStream(stream)
    setRegisteredFace(faceProfile)
    setInterviewStage('room')
  }

  const handleInterviewFinished = (finishedSessionId) => {
    setInterviewStage('setup')
    setWorkspaceTab('review')
    if (finishedSessionId) {
      void loadSession(finishedSessionId)
    }
  }

  async function handleEvaluate(answerId) {
    if (!activeSessionId || evaluatingAnswerId) return

    const requestId = requestIdRef.current
    setEvaluatingAnswerId(answerId)
    setEvaluationErrors((current) => ({ ...current, [answerId]: '' }))

    try {
      await evaluateInterviewAnswer(activeSessionId, answerId)
      if (requestId !== requestIdRef.current) return
      await loadScorecard(activeSessionId, requestId)
    } catch (error) {
      if (requestId !== requestIdRef.current) return
      setEvaluationErrors((current) => ({
        ...current,
        [answerId]: error?.message || 'Evaluation could not be completed.',
      }))
    } finally {
      if (requestId === requestIdRef.current) {
        setEvaluatingAnswerId(null)
      }
    }
  }

  const activeResume = resumes.find((r) => r.id === selectedResumeId)
  const extractedSkills =
    selectedResumeAnalysis?.categorized_skills?.skills || []
  const extractedProjects =
    selectedResumeAnalysis?.structured_resume?.projects || []

  return (
    <div className="space-y-6">
      {/* Workspace Header with Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--cl-border)] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--cl-accent)]/15 text-[var(--cl-accent)]">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--cl-accent)]">
              AI Interview Intelligence
            </p>
          </div>
          <h1 className="mt-1 text-2xl font-medium tracking-[-0.03em] text-[var(--cl-text)]">
            Berri MasterMind & Proctor Verification
          </h1>
        </div>

        {/* View Switcher Tabs */}
        <div className="flex rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] p-1">
          <button
            type="button"
            onClick={() => {
              setWorkspaceTab('take')
              if (!interviewStage || interviewStage === 'setup') {
                setInterviewStage('setup')
              }
            }}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              workspaceTab === 'take'
                ? 'bg-[var(--cl-surface)] text-[var(--cl-text)] shadow-sm'
                : 'text-[var(--cl-muted)] hover:text-[var(--cl-text)]'
            }`}
          >
            <Video className="h-3.5 w-3.5" />
            Live AI Interview Room
          </button>

          <button
            type="button"
            onClick={() => setWorkspaceTab('review')}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              workspaceTab === 'review'
                ? 'bg-[var(--cl-surface)] text-[var(--cl-text)] shadow-sm'
                : 'text-[var(--cl-muted)] hover:text-[var(--cl-text)]'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Scorecard & Integrity Audit
          </button>
        </div>
      </div>

      {/* Mode A: Take Live AI Interview Flow */}
      {workspaceTab === 'take' && (
        <div className="space-y-6">
          {interviewStage === 'setup' && (
            <div className="mx-auto max-w-4xl space-y-6">
              {/* Primary Setup Panel: Grounded AI Interview Configuration */}
              <section className="rounded-3xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-6 shadow-[var(--shadow-soft)] sm:p-8 space-y-6">
                <div>
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--cl-accent)]/20 bg-[var(--cl-accent)]/10 px-3 py-1 text-[11px] font-semibold text-[var(--cl-accent)]">
                    <Sparkles className="h-3 w-3" />
                    Resume-Grounded MasterMind Engine
                  </div>
                  <h2 className="mt-3 text-xl font-medium tracking-tight text-[var(--cl-text)] sm:text-2xl">
                    AI Interview on Your Uploaded Resume
                  </h2>
                  <p className="mt-1.5 text-xs text-[var(--cl-muted)] leading-relaxed sm:text-sm">
                    The AI interviewer analyzes your actual projects, tech stack, and experience to ask dynamic, probing questions tailored specifically to your background.
                  </p>
                </div>

                {/* Step 1: Select Uploaded Resume */}
                <div className="space-y-3">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--cl-muted)]">
                    1. Select Resume from "Resume" Section
                  </label>

                  {resumesLoading ? (
                    <div className="h-20 animate-pulse rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface-muted)]" />
                  ) : resumes.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[var(--cl-border)] p-6 text-center space-y-2">
                      <FileText className="mx-auto h-8 w-8 text-[var(--cl-muted)]" />
                      <p className="text-sm font-medium text-[var(--cl-text)]">
                        No resumes uploaded yet
                      </p>
                      <p className="text-xs text-[var(--cl-muted)]">
                        Upload your resume in the Resume section to enable personalized, resume-grounded AI questions.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {resumes.map((r) => {
                        const isSelected = r.id === selectedResumeId
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setSelectedResumeId(r.id)}
                            className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-all ${
                              isSelected
                                ? 'border-[var(--cl-accent)] bg-[var(--cl-accent)]/5 shadow-sm ring-1 ring-[var(--cl-accent)]/30'
                                : 'border-[var(--cl-border)] bg-[var(--cl-surface-muted)] hover:border-[var(--cl-border-hover)]'
                            }`}
                          >
                            <div
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                                isSelected
                                  ? 'bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)]'
                                  : 'bg-[var(--cl-surface)] text-[var(--cl-muted)]'
                              }`}
                            >
                              <FileText className="h-4 w-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-[var(--cl-text)]">
                                {r.original_filename}
                              </p>
                              <p className="text-[10px] text-[var(--cl-muted)] mt-0.5">
                                Uploaded {new Date(r.created_at).toLocaleDateString()}
                              </p>
                            </div>
                            {isSelected && (
                              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--cl-accent)]" />
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* Step 2: Resume Intelligence Preview */}
                {selectedResumeId && activeResume && (
                  <div className="rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface-muted)]/60 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--cl-text-soft)]">
                        Resume Intelligence Snapshot
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 font-medium">
                        <CheckCircle2 className="h-3 w-3" />
                        Grounded & Ready
                      </span>
                    </div>

                    {analysisLoading ? (
                      <div className="h-12 animate-pulse rounded-xl bg-[var(--cl-surface)]" />
                    ) : (
                      <div className="space-y-2 text-xs">
                        {extractedProjects.length > 0 && (
                          <div>
                            <span className="text-[10px] font-semibold text-[var(--cl-muted)] uppercase tracking-wider block mb-1">
                              Identified Projects:
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {extractedProjects.slice(0, 3).map((proj, idx) => (
                                <span
                                  key={idx}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--cl-border)] bg-[var(--cl-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--cl-text)]"
                                >
                                  <Briefcase className="h-2.5 w-2.5 text-[var(--cl-accent)]" />
                                  {proj.split('—')[0].split('|')[0].trim()}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {extractedSkills.length > 0 && (
                          <div>
                            <span className="text-[10px] font-semibold text-[var(--cl-muted)] uppercase tracking-wider block mb-1">
                              Identified Core Skills:
                            </span>
                            <div className="flex flex-wrap gap-1">
                              {extractedSkills.slice(0, 8).map((skill, idx) => (
                                <span
                                  key={idx}
                                  className="rounded-md bg-[var(--cl-surface)] px-1.5 py-0.5 text-[10px] text-[var(--cl-text-soft)] border border-[var(--cl-border)]"
                                >
                                  {skill.name}
                                </span>
                              ))}
                              {extractedSkills.length > 8 && (
                                <span className="text-[10px] text-[var(--cl-muted)] self-center ml-1">
                                  +{extractedSkills.length - 8} more
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Step 3: Target Role Selection */}
                <div className="space-y-3">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--cl-muted)]">
                    2. Select Target Role
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {TARGET_ROLE_OPTIONS.map((role) => (
                      <button
                        key={role}
                        type="button"
                        onClick={() => {
                          setTargetRole(role)
                          setIsCustomRole(false)
                        }}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                          !isCustomRole && targetRole === role
                            ? 'border-[var(--cl-accent)] bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)] shadow-sm'
                            : 'border-[var(--cl-border)] bg-[var(--cl-surface-muted)] text-[var(--cl-text)] hover:border-[var(--cl-border-hover)]'
                        }`}
                      >
                        {role}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setIsCustomRole(true)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                        isCustomRole
                          ? 'border-[var(--cl-accent)] bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)] shadow-sm'
                          : 'border-[var(--cl-border)] bg-[var(--cl-surface-muted)] text-[var(--cl-text)] hover:border-[var(--cl-border-hover)]'
                      }`}
                    >
                      Custom Role...
                    </button>
                  </div>

                  {isCustomRole && (
                    <input
                      type="text"
                      value={customRoleInput}
                      onChange={(e) => setCustomRoleInput(e.target.value)}
                      placeholder="e.g. Distributed Systems Engineer"
                      className="w-full rounded-xl border border-[var(--cl-border)] bg-[var(--cl-input-bg)] px-3.5 py-2 text-xs text-[var(--cl-text)] outline-none focus:border-[var(--cl-accent)]"
                    />
                  )}
                </div>

                {/* Step 4: Interview Length & Question Count */}
                <div className="space-y-3">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--cl-muted)]">
                    3. Interview Duration & Questions
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { count: 5, mins: 15, label: 'Quick Screening (5 Qs • 15m)' },
                      { count: 8, mins: 25, label: 'Standard Depth (8 Qs • 25m)' },
                      { count: 10, mins: 35, label: 'Comprehensive (10 Qs • 35m)' },
                    ].map((opt) => (
                      <button
                        key={opt.count}
                        type="button"
                        onClick={() => {
                          setQuestionCount(opt.count)
                          setDurationMinutes(opt.mins)
                        }}
                        className={`rounded-xl border p-2.5 text-center transition ${
                          questionCount === opt.count
                            ? 'border-[var(--cl-accent)] bg-[var(--cl-accent)]/10 text-[var(--cl-accent)] font-semibold'
                            : 'border-[var(--cl-border)] bg-[var(--cl-surface-muted)] text-[var(--cl-muted)] hover:text-[var(--cl-text)]'
                        }`}
                      >
                        <span className="block text-xs">{opt.count} Questions</span>
                        <span className="block text-[10px] opacity-75">{opt.mins} minutes</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Error Banner */}
                {generateError && (
                  <div className="flex items-center gap-2 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-400">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{generateError}</span>
                  </div>
                )}

                {/* Primary Launch CTA Button */}
                <button
                  type="button"
                  disabled={generatingSession || !selectedResumeId}
                  onClick={handleStartGroundedInterview}
                  className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[var(--cl-accent)] py-3.5 text-sm font-semibold text-[var(--cl-accent-contrast)] shadow-lg shadow-[var(--cl-accent)]/20 hover:opacity-95 transition disabled:opacity-50"
                >
                  {generatingSession ? (
                    <>
                      <RotateCcw className="h-4 w-4 animate-spin" />
                      Analyzing Resume & Formulating Grounded Questions...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Start Grounded AI Interview
                      <ArrowRight className="h-4 w-4 ml-1" />
                    </>
                  )}
                </button>
              </section>

              {/* Past Sessions for Selected Resume */}
              {selectedResumeId && resumeSessions.length > 0 && (
                <section className="rounded-3xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-6 shadow-[var(--shadow-soft)] space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--cl-text)]">
                        Recent Practice Sessions for this Resume
                      </h3>
                      <p className="text-xs text-[var(--cl-muted)]">
                        Continue an unfinished session or review past scorecards.
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-[var(--cl-border)] rounded-2xl border border-[var(--cl-border)] overflow-hidden">
                    {resumeSessions.slice(0, 5).map((s) => (
                      <div
                        key={s.id}
                        className="flex flex-wrap items-center justify-between gap-3 bg-[var(--cl-surface-muted)]/30 p-3.5 hover:bg-[var(--cl-surface-muted)] transition"
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={`flex h-2.5 w-2.5 rounded-full ${
                              s.status === 'completed'
                                ? 'bg-emerald-400'
                                : 'bg-amber-400 animate-pulse'
                            }`}
                          />
                          <div>
                            <p className="text-xs font-semibold text-[var(--cl-text)]">
                              Session #{s.id} • {s.target_role}
                            </p>
                            <p className="text-[10px] text-[var(--cl-muted)] mt-0.5">
                              {s.answered_questions} of {s.total_questions} answered •{' '}
                              {new Date(s.created_at).toLocaleDateString()}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleViewPastScorecard(s.id)}
                            className="rounded-lg border border-[var(--cl-border)] px-2.5 py-1 text-xs font-medium text-[var(--cl-text-soft)] hover:bg-[var(--cl-surface)] transition"
                          >
                            View Scorecard
                          </button>
                          {s.status !== 'completed' && (
                            <button
                              type="button"
                              onClick={() => handleResumePastSession(s.id)}
                              className="flex items-center gap-1 rounded-lg bg-[var(--cl-accent)] px-2.5 py-1 text-xs font-medium text-[var(--cl-accent-contrast)] shadow-sm hover:opacity-90 transition"
                            >
                              <Play className="h-3 w-3" />
                              Resume
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Accordion: Manual Session ID Fallback */}
              <div className="rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-4 text-xs">
                <button
                  type="button"
                  onClick={() => setShowManualInput((prev) => !prev)}
                  className="flex w-full items-center justify-between text-left font-medium text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
                >
                  <span className="flex items-center gap-1.5">
                    <HelpCircle className="h-3.5 w-3.5" />
                    Have an existing Session ID? Enter it directly
                  </span>
                  <ChevronRight
                    className={`h-4 w-4 transition-transform ${
                      showManualInput ? 'rotate-90' : ''
                    }`}
                  />
                </button>

                {showManualInput && (
                  <form onSubmit={handleManualLiveTake} className="mt-4 flex gap-2">
                    <input
                      inputMode="numeric"
                      value={sessionIdInput}
                      onChange={(e) => {
                        setSessionIdInput(e.target.value)
                        setValidationError('')
                      }}
                      placeholder="e.g. 10"
                      className="flex-1 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-input-bg)] px-3 py-2 text-xs text-[var(--cl-text)] outline-none focus:border-[var(--cl-accent)]"
                    />
                    <button
                      type="submit"
                      disabled={sessionLoading}
                      className="rounded-xl bg-[var(--cl-accent)] px-4 py-2 text-xs font-semibold text-[var(--cl-accent-contrast)] hover:opacity-95 transition"
                    >
                      {sessionLoading ? 'Loading...' : 'Launch ID'}
                    </button>
                  </form>
                )}
                {validationError && (
                  <p className="mt-2 text-xs text-red-400">{validationError}</p>
                )}
              </div>
            </div>
          )}

          {interviewStage === 'check' && (
            <HardwareCheckScreen
              session={session}
              onProceed={handleHardwarePassed}
              onCancel={() => setInterviewStage('setup')}
            />
          )}

          {interviewStage === 'room' && (
            <LiveInterviewRoom
              session={session}
              resumeTitle={activeResume?.original_filename}
              mode={interviewMode}
              stream={liveStream}
              registeredFace={registeredFace}
              onFinish={handleInterviewFinished}
              onExit={() => setInterviewStage('setup')}
            />
          )}
        </div>
      )}

      {/* Mode B: Scorecard & Audit Review Flow */}
      {workspaceTab === 'review' && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--cl-accent)]">
                  Interview practice
                </p>
                <h1 className="mt-2 text-2xl font-medium tracking-[-0.03em] text-[var(--cl-text)]">
                  Review your interview scorecard
                </h1>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--cl-muted)]">
                  Enter an interview session ID to review rubric-grounded feedback
                  and decide what to practice next.
                </p>
              </div>

              {session?.id && (
                <span className="rounded-full border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.13em] text-[var(--cl-muted)]">
                  Session {session.id}
                </span>
              )}

              <form
                onSubmit={handleSubmit}
                className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-[320px]"
              >
                <label
                  htmlFor="interview-session-id"
                  className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--cl-faint)]"
                >
                  Interview session ID
                </label>
                <div className="flex gap-2">
                  <input
                    id="interview-session-id"
                    inputMode="numeric"
                    value={sessionIdInput}
                    onChange={(event) => {
                      setSessionIdInput(event.target.value)
                      setValidationError('')
                    }}
                    placeholder="e.g. 1"
                    className="w-full rounded-xl border border-[var(--cl-border)] bg-[var(--cl-input-bg)] px-3.5 py-2.5 text-sm text-[var(--cl-text)] outline-none transition focus:border-[var(--cl-accent)]"
                  />
                  <button
                    type="submit"
                    className="inline-flex shrink-0 items-center justify-center rounded-xl bg-[var(--cl-accent)] px-4 py-2.5 text-xs font-semibold text-[var(--cl-accent-contrast)] shadow-sm transition hover:opacity-95"
                  >
                    Load scorecard
                  </button>
                </div>
                {validationError && (
                  <p className="text-xs text-[var(--cl-danger)]">
                    {validationError}
                  </p>
                )}
              </form>
            </div>
          </section>

          {sessionLoading || scorecardLoading ? (
            <div
              className="rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-6"
              aria-label="Loading interview scorecard"
            >
              <div className="h-5 w-2/5 animate-pulse rounded bg-[var(--cl-surface-muted)]" />
              <div className="mt-4 h-24 animate-pulse rounded-xl bg-[var(--cl-surface-muted)]" />
            </div>
          ) : sessionError || scorecardError ? (
            <section
              className="rounded-2xl border border-red-300/15 bg-red-300/[0.035] p-6"
              role="alert"
            >
              <h2 className="text-base font-medium text-red-400">
                Scorecard unavailable
              </h2>
              <p className="mt-2 text-sm leading-6 text-red-300">
                {sessionError || scorecardError}
              </p>
              <button
                type="button"
                onClick={handleRetry}
                className="mt-4 rounded-lg border border-red-200/20 px-3 py-2 text-xs font-medium text-red-200 transition hover:bg-red-200/10"
              >
                Retry
              </button>
            </section>
          ) : scorecard && session ? (
            <InterviewScorecard
              scorecard={scorecard}
              session={session}
              expandedId={expandedId}
              evaluatingAnswerId={evaluatingAnswerId}
              evaluationErrors={evaluationErrors}
              onToggleQuestion={setExpandedId}
              onEvaluateAnswer={handleEvaluate}
            />
          ) : (
            <section className="rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-6">
              <p className="text-sm leading-6 text-[var(--cl-muted)]">
                Load an interview session to see its scorecard and candidate feedback.
              </p>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
