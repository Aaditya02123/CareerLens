import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Mic,
  MicOff,
  Volume2,
  Video,
  VideoOff,
  Send,
  Code2,
  Maximize2,
  Minimize2,
  ShieldAlert,
  ShieldCheck,
  RotateCcw,
  Clock,
  FileText,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Radio,
  Lock,
  ArrowLeftRight,
  Sparkles,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import { useSpeechRecognition } from '../../hooks/useSpeechRecognition'
import { useSpeechSynthesis } from '../../hooks/useSpeechSynthesis'
import { useAudioMeter } from '../../hooks/useAudioMeter'
import { useFaceDetection } from '../../hooks/useFaceDetection'
import {
  fetchModelAnswerComparison,
  recordProctoringEvent,
  requestAdaptiveDecision,
  submitInterviewAnswer,
  syncInterviewGapsToRoadmap,
} from '../../services/api/interviewProctoring'

function getIsFullscreen() {
  if (typeof document === 'undefined') return false
  return Boolean(
    document.fullscreenElement ||
    document.webkitFullscreenElement ||
    document.mozFullScreenElement ||
    document.msFullscreenElement
  )
}

async function requestAppFullscreen() {
  if (typeof document === 'undefined') return
  try {
    const el = document.documentElement
    if (el.requestFullscreen) {
      await el.requestFullscreen()
    } else if (el.webkitRequestFullscreen) {
      await el.webkitRequestFullscreen()
    } else if (el.msRequestFullscreen) {
      await el.msRequestFullscreen()
    }
  } catch {
    // Browser may require direct candidate user gesture
  }
}

async function exitAppFullscreen() {
  if (typeof document === 'undefined') return
  try {
    if (document.exitFullscreen) {
      await document.exitFullscreen()
    } else if (document.webkitExitFullscreen) {
      await document.webkitExitFullscreen()
    }
  } catch {
    // Ignore
  }
}

export default function LiveInterviewRoom({
  session,
  resumeTitle = '',
  mode = 'practice', // 'practice' | 'proctored'
  stream = null,
  registeredFace = null,
  onFinish,
  onExit,
}) {
  const videoRef = useRef(null)
  const answerStartTimeRef = useRef(0)
  const hasSpokenQuestionRef = useRef({})
  const prevTranscriptRef = useRef('')
  const lastFaceViolationTimeRef = useRef(0)
  const lastResizeViolationTimeRef = useRef(0)
  const readingIntervalRef = useRef(null)

  const [activeStream, setActiveStream] = useState(stream)
  const activeStreamRef = useRef(activeStream)

  useEffect(() => {
    activeStreamRef.current = activeStream
  }, [activeStream])

  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0)
  const [candidateAnswer, setCandidateAnswer] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submissionFeedback, setSubmissionFeedback] = useState(null)
  const [scratchpadOpen, setScratchpadOpen] = useState(false)
  const [scratchpadText, setScratchpadText] = useState('')
  const [proctorFlagsCount, setProctorFlagsCount] = useState(0)
  const [isCameraOn, setIsCameraOn] = useState(true)
  const [isMicOn, setIsMicOn] = useState(true)
  const [interviewComplete, setInterviewComplete] = useState(false)
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [questionElapsedSeconds, setQuestionElapsedSeconds] = useState(0)

  // Floating Camera Position: 'bottom-right' (default) or 'bottom-left'
  const [cameraPosition, setCameraPosition] = useState('bottom-right')
  const [evidenceExpanded, setEvidenceExpanded] = useState(true)

  // Question reading animation state
  const [activeReadingWordIndex, setActiveReadingWordIndex] = useState(-1)

  // Fullscreen & Lockdown State
  const [isFullscreenActive, setIsFullscreenActive] = useState(getIsFullscreen)
  const [showFullscreenPrompt, setShowFullscreenPrompt] = useState(false)

  // Proctoring Violations & Disqualification State
  const [proctorViolations, setProctorViolations] = useState([])
  const [activeWarning, setActiveWarning] = useState(null)
  const [isDisqualified, setIsDisqualified] = useState(false)
  const [disqualificationReason, setDisqualificationReason] = useState('')
  const lastViolationTimeRef = useRef(0)
  const violationCountRef = useRef(0)
  const chimeContextRef = useRef(null)

  // Clean up Web Audio context on unmount
  useEffect(() => {
    return () => {
      if (chimeContextRef.current && chimeContextRef.current.state !== 'closed') {
        chimeContextRef.current.close().catch(() => {})
      }
      if (readingIntervalRef.current) {
        clearInterval(readingIntervalRef.current)
      }
    }
  }, [])

  const [questionsList, setQuestionsList] = useState(() => session?.questions || [])
  const [roadmapSynced, setRoadmapSynced] = useState(false)

  useEffect(() => {
    setQuestionsList(session?.questions || [])
  }, [session?.id, session?.questions])

  const questions = questionsList
  const currentQuestion = questions[activeQuestionIndex] || null
  const currentQuestionText = currentQuestion?.question || ''

  const questionWords = useMemo(() => {
    if (!currentQuestionText) return []
    return currentQuestionText.split(/\s+/)
  }, [currentQuestionText])

  const handleFinalChunk = useCallback((chunk) => {
    if (chunk) {
      setCandidateAnswer((prev) => (prev ? `${prev.trim()} ${chunk.trim()}` : chunk.trim()))
    }
  }, [])

  const {
    isListening,
    interimTranscript,
    startListening,
    stopListening,
    resetTranscript,
  } = useSpeechRecognition({ onFinalChunk: handleFinalChunk })

  const { isSpeaking: isAiSpeaking, speak, cancel: cancelAiSpeech } =
    useSpeechSynthesis()

  const { audioLevel, isSpeaking: isCandidateSpeaking } = useAudioMeter(activeStream)

  const {
    faceCount,
    isFaceAligned,
  } = useFaceDetection({
    videoRef,
    isEnabled: isCameraOn,
    intervalMs: 800,
  })

  // Audio warning chime for violations
  const playWarningChime = useCallback((isCritical = false) => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext
      if (!AudioCtx) return

      if (!chimeContextRef.current || chimeContextRef.current.state === 'closed') {
        chimeContextRef.current = new AudioCtx()
      }
      const ctx = chimeContextRef.current
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {})
      }

      const osc = ctx.createOscillator()
      const gain = ctx.createGain()

      osc.type = isCritical ? 'sawtooth' : 'sine'
      osc.frequency.setValueAtTime(isCritical ? 180 : 440, ctx.currentTime)
      osc.frequency.exponentialRampToValueAtTime(isCritical ? 90 : 880, ctx.currentTime + 0.3)

      gain.gain.setValueAtTime(0.3, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35)

      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start()
      osc.stop(ctx.currentTime + 0.35)
    } catch {
      // Audio chime fallback
    }
  }, [])

  // Proctoring violation handler
  const triggerProctoringViolation = useCallback(
    (violationType, violationLabel) => {
      if (isDisqualified || interviewComplete) return

      if (mode !== 'proctored') {
        setProctorFlagsCount((c) => c + 1)
        void recordProctoringEvent(
          session?.id,
          violationType,
          'low',
          {
            timestamp: new Date().toISOString(),
            question_order: currentQuestion?.question_order || activeQuestionIndex + 1,
          }
        )
        return
      }

      const now = Date.now()
      if (now - lastViolationTimeRef.current < 1200) return
      lastViolationTimeRef.current = now

      violationCountRef.current += 1
      const violationCount = violationCountRef.current

      const timeStr = new Date().toLocaleTimeString()
      const violationItem = {
        id: violationCount,
        type: violationLabel,
        rawType: violationType,
        timestamp: timeStr,
        questionOrder: currentQuestion?.question_order || activeQuestionIndex + 1,
      }

      setProctorViolations((prev) => [...prev, violationItem])
      setProctorFlagsCount(violationCount)

      if (session?.id) {
        void recordProctoringEvent(
          session.id,
          violationType,
          violationCount > 3 ? 'high' : 'medium',
          {
            violation_count: violationCount,
            violation_type: violationLabel,
            timestamp: new Date().toISOString(),
            question_order: currentQuestion?.question_order || activeQuestionIndex + 1,
          }
        )
      }

      if (violationCount > 3) {
        playWarningChime(true)
        setIsDisqualified(true)
        setDisqualificationReason(
          `Assessment Terminated: You violated assessment integrity policies more than 3 times (Total violations: ${violationCount}, Last event: ${violationLabel}). Proctored assessments prohibit tab switching, exiting fullscreen, window shortening, and unauthorized individuals in camera view.`
        )
        if (activeStreamRef.current) {
          activeStreamRef.current.getTracks().forEach((t) => t.stop())
        }
        stopListening()
        cancelAiSpeech()
      } else {
        playWarningChime(false)
        let warningMessage = ''
        if (violationType === 'multiple_faces') {
          warningMessage =
            `INTEGRITY WARNING (${violationCount} of 3): Multiple individuals were detected in your camera frame (${violationLabel}). Proctored interview policy strictly mandates that the candidate must be alone in view. You have ${3 - violationCount} warning(s) remaining before automatic disqualification.`
        } else if (violationType === 'fullscreen_exit') {
          warningMessage =
            `INTEGRITY WARNING (${violationCount} of 3): Fullscreen mode was exited or minimized. Proctored interviews require uninterrupted fullscreen display. You have ${3 - violationCount} warning(s) remaining before automatic disqualification.`
        } else if (violationType === 'screen_resized') {
          warningMessage =
            `INTEGRITY WARNING (${violationCount} of 3): Window was resized or shortened below examination parameters. Dual-window or split-screen viewing is prohibited. You have ${3 - violationCount} warning(s) remaining before automatic disqualification.`
        } else if (violationCount === 1) {
          warningMessage =
            'You navigated away from the assessment window. Switching tabs or opening external applications is strictly prohibited in Proctored Mode. You have 2 warnings remaining before immediate disqualification.'
        } else if (violationCount === 2) {
          warningMessage =
            'Second integrity violation detected! You lost window focus or opened an external application. ONLY 1 WARNING REMAINS before your interview is permanently terminated.'
        } else {
          warningMessage =
            'FINAL WARNING (3 of 3): Integrity boundary violation detected. ANY FURTHER VIOLATION WILL RESULT IN IMMEDIATE TERMINATION AND DISQUALIFICATION.'
        }

        setActiveWarning({
          count: violationCount,
          type: violationLabel,
          timestamp: timeStr,
          message: warningMessage,
        })
      }
    },
    [
      mode,
      isDisqualified,
      interviewComplete,
      currentQuestion?.question_order,
      activeQuestionIndex,
      session,
      playWarningChime,
      stopListening,
      cancelAiSpeech,
    ]
  )

  // 1. Fullscreen Enforcement & Automatic Entry on Mount
  useEffect(() => {
    void requestAppFullscreen()
  }, [])

  // Fullscreen change listener
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFull = getIsFullscreen()
      setIsFullscreenActive(isFull)
      if (!isFull && mode === 'proctored' && !isDisqualified && !interviewComplete) {
        setShowFullscreenPrompt(true)
        triggerProctoringViolation(
          'fullscreen_exit',
          'Fullscreen Mode Exited / Window Minimized'
        )
      } else if (isFull) {
        setShowFullscreenPrompt(false)
      }
    }

    document.addEventListener('fullscreenchange', handleFullscreenChange)
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange)
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange)
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange)
    }
  }, [mode, isDisqualified, interviewComplete, triggerProctoringViolation])

  // Screen resize / shortening detection
  useEffect(() => {
    if (mode !== 'proctored') return

    const handleWindowResize = () => {
      const now = Date.now()
      if (now - lastResizeViolationTimeRef.current < 2000) return

      const isFull = getIsFullscreen()
      const screenW = window.screen?.availWidth || 1280
      const screenH = window.screen?.availHeight || 800

      const isShortened =
        !isFull &&
        (window.innerWidth < screenW * 0.82 ||
          window.innerHeight < screenH * 0.72 ||
          window.innerWidth < 1024 ||
          window.innerHeight < 600)

      if (isShortened && !isDisqualified && !interviewComplete) {
        lastResizeViolationTimeRef.current = now
        setShowFullscreenPrompt(true)
        triggerProctoringViolation(
          'screen_resized',
          'Window Shortened / Split-Screen Detected'
        )
      }
    }

    window.addEventListener('resize', handleWindowResize)
    return () => {
      window.removeEventListener('resize', handleWindowResize)
    }
  }, [mode, isDisqualified, interviewComplete, triggerProctoringViolation])

  const handleToggleFullscreen = async () => {
    if (getIsFullscreen()) {
      await exitAppFullscreen()
      setIsFullscreenActive(false)
    } else {
      await requestAppFullscreen()
      setIsFullscreenActive(true)
      setShowFullscreenPrompt(false)
    }
  }

  const handleReenterFullscreen = async () => {
    await requestAppFullscreen()
    setIsFullscreenActive(true)
    setShowFullscreenPrompt(false)
  }

  // Real-time detection & enforcement when multiple faces appear in camera view
  useEffect(() => {
    if (faceCount > 1 && mode === 'proctored' && !isDisqualified && !interviewComplete) {
      const now = Date.now()
      if (now - lastFaceViolationTimeRef.current >= 4500) {
        lastFaceViolationTimeRef.current = now
        triggerProctoringViolation(
          'multiple_faces',
          `Multiple Faces Detected (${faceCount} Persons in View)`
        )
      }
    }
  }, [faceCount, mode, isDisqualified, interviewComplete, triggerProctoringViolation])

  // Live display: reflects words and letters as they are spoken in real time
  const displayedAnswer = interimTranscript
    ? (candidateAnswer ? `${candidateAnswer.trim()} ${interimTranscript.trim()}` : interimTranscript.trim())
    : candidateAnswer

  // Camera & Audio Stream Lifecycle Management
  useEffect(() => {
    let localStream = null
    let isCancelled = false

    async function ensureMediaStream() {
      const hasLiveVideo =
        stream && stream.getVideoTracks().some((track) => track.readyState === 'live')
      const hasLiveAudio =
        stream && stream.getAudioTracks().some((track) => track.readyState === 'live')

      if (hasLiveVideo && hasLiveAudio) {
        setActiveStream(stream)
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          videoRef.current.play().catch(() => {})
        }
        return
      }

      try {
        if (!navigator?.mediaDevices?.getUserMedia) return
        const newStream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            facingMode: 'user',
          },
          audio: true,
        })

        if (isCancelled) {
          newStream.getTracks().forEach((t) => t.stop())
          return
        }

        localStream = newStream
        setActiveStream(newStream)

        if (videoRef.current) {
          videoRef.current.srcObject = newStream
          videoRef.current.play().catch(() => {})
        }
      } catch {
        // Fallback gracefully
      }
    }

    void ensureMediaStream()

    return () => {
      isCancelled = true
      if (localStream) {
        localStream.getTracks().forEach((track) => track.stop())
      }
      if (activeStreamRef.current) {
        activeStreamRef.current.getTracks().forEach((track) => track.stop())
      }
    }
  }, [stream])

  useEffect(() => {
    if (videoRef.current && activeStream) {
      videoRef.current.srcObject = activeStream
      videoRef.current.play().catch(() => {})
    }
  }, [activeStream])

  // Timers
  useEffect(() => {
    if (interviewComplete) return
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1)
      setQuestionElapsedSeconds((prev) => prev + 1)
    }, 1000)
    return () => clearInterval(timer)
  }, [interviewComplete])

  useEffect(() => {
    setQuestionElapsedSeconds(0)
    answerStartTimeRef.current = Date.now()
  }, [activeQuestionIndex])

  // Proctoring Telemetry Listeners
  useEffect(() => {
    if (!session?.id) return

    const handleVisibilityChange = () => {
      if (document.hidden) {
        triggerProctoringViolation('tab_switch', 'Tab Switch Detected')
      }
    }

    const handleWindowBlur = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        triggerProctoringViolation('window_blur', 'Window Focus Lost / External App Opened')
      }
    }

    const handlePaste = (event) => {
      setProctorFlagsCount((c) => c + 1)
      void recordProctoringEvent(session.id, 'paste_detected', 'high', {
        pasted_length: event.clipboardData?.getData('text')?.length || 0,
        question_order: currentQuestion?.question_order,
      })
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('blur', handleWindowBlur)
    window.addEventListener('paste', handlePaste)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('blur', handleWindowBlur)
      window.removeEventListener('paste', handlePaste)
    }
  }, [session?.id, currentQuestion?.question_order, triggerProctoringViolation])

  // Question Reading Animation + Speech Synthesis
  useEffect(() => {
    if (!currentQuestion || hasSpokenQuestionRef.current[currentQuestion.id]) return

    hasSpokenQuestionRef.current[currentQuestion.id] = true
    resetTranscript()
    prevTranscriptRef.current = ''
    setCandidateAnswer('')
    setActiveReadingWordIndex(0)

    // Fallback timer for reading highlight progression
    const totalWords = questionWords.length || 1
    let wordCursor = 0
    if (readingIntervalRef.current) clearInterval(readingIntervalRef.current)

    readingIntervalRef.current = setInterval(() => {
      wordCursor += 1
      setActiveReadingWordIndex(wordCursor)
      if (wordCursor >= totalWords) {
        clearInterval(readingIntervalRef.current)
      }
    }, 280)

    speak(
      currentQuestion.question,
      () => {
        // onStart
      },
      () => {
        // onEnd
        if (readingIntervalRef.current) clearInterval(readingIntervalRef.current)
        setActiveReadingWordIndex(totalWords)
        if (isMicOn && !isDisqualified && !interviewComplete) {
          startListening()
        }
      },
      (boundaryEvent) => {
        // onBoundary (speech word hit)
        if (boundaryEvent?.charIndex !== undefined) {
          const charIdx = boundaryEvent.charIndex
          const textUpToChar = currentQuestion.question.slice(0, charIdx)
          const wordCountSoFar = textUpToChar.trim().split(/\s+/).length - 1
          setActiveReadingWordIndex(Math.max(0, wordCountSoFar))
        }
      }
    )

    return () => {
      if (readingIntervalRef.current) clearInterval(readingIntervalRef.current)
    }
  }, [
    currentQuestion,
    questionWords.length,
    speak,
    isMicOn,
    isDisqualified,
    interviewComplete,
    startListening,
    resetTranscript,
  ])

  // Keep mic active proactively when candidate is expected to speak
  useEffect(() => {
    if (typeof document !== 'undefined' && document.hidden) return
    if (isMicOn && !isAiSpeaking && !isDisqualified && !interviewComplete && !isListening) {
      startListening()
    }
  }, [isMicOn, isAiSpeaking, isDisqualified, interviewComplete, isListening, startListening])

  const handleReplayQuestion = useCallback(() => {
    if (!currentQuestion) return
    setActiveReadingWordIndex(0)

    const totalWords = questionWords.length || 1
    let wordCursor = 0
    if (readingIntervalRef.current) clearInterval(readingIntervalRef.current)

    readingIntervalRef.current = setInterval(() => {
      wordCursor += 1
      setActiveReadingWordIndex(wordCursor)
      if (wordCursor >= totalWords) {
        clearInterval(readingIntervalRef.current)
      }
    }, 280)

    speak(
      currentQuestion.question,
      () => {},
      () => {
        if (readingIntervalRef.current) clearInterval(readingIntervalRef.current)
        setActiveReadingWordIndex(totalWords)
      },
      (boundaryEvent) => {
        if (boundaryEvent?.charIndex !== undefined) {
          const charIdx = boundaryEvent.charIndex
          const textUpToChar = currentQuestion.question.slice(0, charIdx)
          const wordCountSoFar = textUpToChar.trim().split(/\s+/).length - 1
          setActiveReadingWordIndex(Math.max(0, wordCountSoFar))
        }
      }
    )
  }, [currentQuestion, questionWords.length, speak])

  const toggleMic = () => {
    if (activeStream) {
      activeStream.getAudioTracks().forEach((track) => {
        track.enabled = !track.enabled
      })
    }
    if (isMicOn) {
      stopListening()
      setIsMicOn(false)
    } else {
      startListening()
      setIsMicOn(true)
    }
  }

  const toggleCamera = () => {
    if (activeStream) {
      activeStream.getVideoTracks().forEach((track) => {
        track.enabled = !track.enabled
      })
      setIsCameraOn((prev) => !prev)
    }
  }

  const handleClearAnswer = () => {
    setCandidateAnswer('')
    resetTranscript()
    prevTranscriptRef.current = ''
  }

  // Answer Submission Flow
  const handleSubmitAnswer = async () => {
    if (!currentQuestion || submitting) return

    const combinedAnswer = (
      displayedAnswer +
      (scratchpadText ? `\n\n[Candidate Scratchpad / Code]:\n${scratchpadText}` : '')
    ).trim()

    if (!combinedAnswer) {
      setSubmitError('Please provide or speak your response before submitting.')
      return
    }

    setSubmitting(true)
    setSubmitError('')
    stopListening()
    cancelAiSpeech()

    const durationSeconds = Math.max(
      5,
      Math.round((Date.now() - answerStartTimeRef.current) / 1000)
    )

    try {
      const updatedSession = await submitInterviewAnswer(
        session.id,
        currentQuestion.id,
        currentQuestion.question_order,
        combinedAnswer
      )

      const latestAnswer =
        updatedSession?.answers?.[updatedSession.answers.length - 1]
      const answerId = latestAnswer?.id || currentQuestion.id

      if (typeof fetchModelAnswerComparison === 'function') {
        void Promise.resolve(
          fetchModelAnswerComparison(
            session.id,
            answerId,
            durationSeconds
          )
        ).catch(() => {})
      }

      let injectedFollowUp = false
      let totalAfterDecision = questions.length

      if (!currentQuestion.is_follow_up && typeof requestAdaptiveDecision === 'function') {
        try {
          const adaptive = await requestAdaptiveDecision(session.id, currentQuestion.id)
          if (
            adaptive?.outcome === 'ask_follow_up' &&
            adaptive?.follow_up_question &&
            !questions.some((q) => q.id === adaptive.follow_up_question.id)
          ) {
            injectedFollowUp = true
            totalAfterDecision = questions.length + 1
            setQuestionsList((prev) => {
              const next = [...prev]
              next.splice(activeQuestionIndex + 1, 0, adaptive.follow_up_question)
              return next
            })
          }
        } catch {
          // Adaptive decision is non-blocking
        }
      }

      setSubmissionFeedback({
        questionNumber: currentQuestion.question_order || activeQuestionIndex + 1,
        message: injectedFollowUp
          ? 'Answer accepted — Chakra AI is escalating with a targeted follow-up!'
          : 'Response recorded & evaluated successfully.',
      })

      if (injectedFollowUp || activeQuestionIndex < totalAfterDecision - 1) {
        setActiveQuestionIndex((prev) => prev + 1)
        setCandidateAnswer('')
        resetTranscript()
        prevTranscriptRef.current = ''
        setScratchpadText('')
        setTimeout(() => setSubmissionFeedback(null), 4000)
      } else {
        setInterviewComplete(true)
        if (typeof syncInterviewGapsToRoadmap === 'function') {
          syncInterviewGapsToRoadmap(session.id)
            .then(() => setRoadmapSynced(true))
            .catch(() => {})
        }
      }
    } catch (err) {
      setSubmitError(err?.message || 'Failed to submit answer. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  // Keyboard shortcut Ctrl+Enter / Cmd+Enter
  const handleKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault()
      void handleSubmitAnswer()
    }
  }

  const formatTimer = (totalSec) => {
    const mins = Math.floor(totalSec / 60)
    const secs = totalSec % 60
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
  }

  const wordCount = displayedAnswer.trim()
    ? displayedAnswer.trim().split(/\s+/).length
    : 0

  // 1. Disqualification State
  if (isDisqualified) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#07090e] p-6 text-slate-100 overflow-y-auto">
        <div className="max-w-2xl w-full rounded-3xl border border-red-500/40 bg-[#0d111a] p-8 shadow-2xl space-y-6 animate-fade-in">
          <div className="flex items-center gap-4 border-b border-red-500/20 pb-5">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/15 border border-red-500/30 text-red-500">
              <ShieldAlert className="h-8 w-8" />
            </div>
            <div>
              <span className="rounded-full bg-red-500/20 border border-red-500/30 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-red-400 font-mono">
                Integrity Violation • Disqualified
              </span>
              <h2 className="text-xl font-bold text-red-400 mt-1 tracking-tight">
                Live Assessment Terminated
              </h2>
            </div>
          </div>

          <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-red-400 font-mono">
              Disqualification Reason:
            </h4>
            <p className="text-sm font-medium text-red-200 leading-relaxed">
              {disqualificationReason}
            </p>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 font-mono">
              Recorded Violation Audit Trail:
            </h4>
            <div className="space-y-2 max-h-60 overflow-y-auto cl-scrollbar">
              {proctorViolations.map((v, idx) => (
                <div
                  key={v.id || idx}
                  className="flex items-center justify-between rounded-xl border border-red-500/20 bg-slate-900/60 px-4 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2 text-red-300">
                    <span className="font-mono font-bold text-red-400">#{idx + 1}</span>
                    <span>{v.type}</span>
                    <span className="text-[10px] text-slate-400">
                      (Question {v.questionOrder})
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {v.timestamp}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
            <span className="text-xs text-slate-500">
              Security incident has been logged in assessment audit report.
            </span>
            {onExit && (
              <button
                type="button"
                onClick={onExit}
                className="rounded-xl bg-red-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-red-500 transition shadow-lg"
              >
                Exit Assessment
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  // 2. Interview Complete State
  if (interviewComplete) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#07090e] p-6 text-slate-100 overflow-y-auto">
        <div className="max-w-2xl w-full rounded-3xl border border-slate-800 bg-[#0d111a] p-8 text-center shadow-2xl space-y-6 animate-fade-in">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
            <CheckCircle2 className="h-8 w-8" />
          </div>

          <div>
            <span className="text-[10px] font-mono font-semibold uppercase tracking-[0.2em] text-emerald-400">
              Interview Finished
            </span>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight text-white">
              All Questions Completed & Evaluated
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Your responses have been recorded, benchmarked against role rubrics, and stored in your interview portfolio.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 rounded-2xl border border-slate-800 bg-slate-900/50 p-4 text-xs text-slate-400">
            <div className="text-center">
              <span className="block font-semibold text-white text-base">
                {questions.length} / {questions.length}
              </span>
              <span className="text-[11px]">Questions Answered</span>
            </div>
            <div className="text-center border-x border-slate-800">
              <span className="block font-semibold text-white text-base font-mono">
                {formatTimer(elapsedSeconds)}
              </span>
              <span className="text-[11px]">Total Time</span>
            </div>
            <div className="text-center">
              <span className="block font-semibold text-white text-base">
                {proctorFlagsCount === 0 ? '100% Clean' : `${proctorFlagsCount} Flags`}
              </span>
              <span className="text-[11px]">Integrity Audit</span>
            </div>
          </div>

          {roadmapSynced && (
            <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2.5 text-xs text-indigo-300">
              Weak competencies &amp; missing repository practices automatically synced to your Learning Roadmap.
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              void exitAppFullscreen()
              onFinish(session.id)
            }}
            className="w-full rounded-2xl bg-indigo-600 py-3.5 text-xs font-semibold text-white shadow-lg hover:bg-indigo-500 transition"
          >
            View Performance Summary, Better Answers &amp; Skill Gaps
          </button>
        </div>
      </div>
    )
  }

  // 3. Immersive Single Fullscreen Chakra AI-Style Stage
  return (
    <div className="fixed inset-0 z-50 h-screen w-screen bg-[#07090e] text-slate-100 flex flex-col overflow-hidden select-none font-sans">
      {/* Background ambient radial illumination */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgba(99,102,241,0.12),rgba(255,255,255,0))]" />

      {/* Top Cockpit Header */}
      <header className="relative z-10 border-b border-slate-800/80 bg-[#0a0d16]/90 px-4 sm:px-6 py-3 backdrop-blur-xl flex items-center justify-between gap-4">
        {/* Left: Branding & Session Context */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500/20 to-cyan-500/20 border border-indigo-500/30 text-indigo-400 shrink-0">
            <Radio className="h-4 w-4 animate-pulse" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-indigo-400">
                Live AI Interview Room
              </span>
              {resumeTitle && (
                <span className="truncate max-w-[200px] sm:max-w-xs rounded-md bg-slate-800/80 border border-slate-700/60 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                  {resumeTitle}
                </span>
              )}
            </div>
            <h2 className="text-xs font-semibold text-slate-200 truncate flex items-center gap-2">
              <span>Question {activeQuestionIndex + 1} of {questions.length}</span>
              {currentQuestion?.target_competency && (
                <span className="text-slate-400 font-normal hidden md:inline">
                  • {currentQuestion.target_competency}
                </span>
              )}
            </h2>
          </div>
        </div>

        {/* Center: Stepper & Split Clocks */}
        <div className="hidden lg:flex items-center gap-3">
          {/* Question Capsules */}
          <div className="flex items-center gap-1.5 bg-slate-900/80 border border-slate-800/90 rounded-full px-3 py-1">
            {questions.map((q, idx) => {
              const isPast = idx < activeQuestionIndex
              const isCurr = idx === activeQuestionIndex
              return (
                <span
                  key={q.id || idx}
                  className={`h-2 rounded-full transition-all duration-300 ${
                    isPast
                      ? 'w-5 bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.4)]'
                      : isCurr
                      ? 'w-8 bg-gradient-to-r from-indigo-500 to-cyan-400 shadow-[0_0_10px_rgba(99,102,241,0.6)] animate-pulse'
                      : 'w-2 bg-slate-800'
                  }`}
                  title={`Question ${idx + 1}`}
                />
              )
            })}
          </div>

          {/* Timers */}
          <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-1 text-xs font-mono text-slate-300 shadow-inner">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            <span>Q: {formatTimer(questionElapsedSeconds)}</span>
            <span className="text-slate-600">|</span>
            <span className="text-slate-400">Total: {formatTimer(elapsedSeconds)}</span>
          </div>
        </div>

        {/* Right: Security Badge & Action Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Proctoring Status Pill */}
          {mode === 'proctored' ? (
            <div
              className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-mono font-medium border shadow-sm transition ${
                proctorViolations.length > 0
                  ? 'border-red-500/40 bg-red-950/30 text-red-400'
                  : 'border-emerald-500/30 bg-emerald-950/20 text-emerald-400'
              }`}
            >
              {proctorViolations.length > 0 ? (
                <>
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>{proctorViolations.length} / 3 Warnings Used</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="hidden sm:inline">Verified Clean (0/3 Warnings)</span>
                  <span className="sm:hidden">0/3 Safe</span>
                </>
              )}
            </div>
          ) : (
            <span className="rounded-xl bg-indigo-500/10 border border-indigo-500/20 px-2.5 py-1 text-xs font-mono font-medium text-indigo-300">
              Coaching Mode
            </span>
          )}

          {/* Fullscreen Button */}
          <button
            type="button"
            onClick={handleToggleFullscreen}
            className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900/70 p-2 text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition"
            title={isFullscreenActive ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          >
            {isFullscreenActive ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          {/* Scratchpad Trigger */}
          <button
            type="button"
            onClick={() => setScratchpadOpen((o) => !o)}
            className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-mono border transition ${
              scratchpadOpen
                ? 'border-indigo-500 bg-indigo-600 text-white shadow-lg'
                : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Scratchpad</span>
          </button>

          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-1.5 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-white transition"
            >
              Exit Room
            </button>
          )}
        </div>
      </header>

      {/* Submission Feedback Toast Banner */}
      {submissionFeedback && (
        <div className="relative z-20 mx-auto mt-2 max-w-xl w-full px-4 animate-fade-in">
          <div className="flex items-center justify-between rounded-2xl border border-emerald-500/40 bg-emerald-950/80 px-4 py-2.5 text-xs text-emerald-300 shadow-xl backdrop-blur-xl">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>
                <strong>Question {submissionFeedback.questionNumber} Accepted!</strong> {submissionFeedback.message}
              </span>
            </div>
            <span className="font-mono text-[10px] text-emerald-400/80">Next Question...</span>
          </div>
        </div>
      )}

      {/* Main Conversational Stage (Center Focused, HackerRank Chakra AI Inspired) */}
      <main className="relative z-10 flex-1 overflow-y-auto px-4 py-4 sm:py-6 cl-scrollbar flex flex-col justify-between">
        <div className="mx-auto max-w-4xl w-full space-y-4">
          {/* 1. AI Interviewer Card with Dynamic Karaoke Word Reading Animation */}
          <section className="relative overflow-hidden rounded-3xl border border-slate-800/90 bg-[#0b0e17]/90 p-5 sm:p-7 shadow-2xl backdrop-blur-xl space-y-4">
            {/* Top metadata & speech visualizer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/60 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 shadow-inner">
                  <Sparkles className="h-3.5 w-3.5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-indigo-400">
                      Chakra AI Examiner
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">
                      • Question {activeQuestionIndex + 1} of {questions.length}
                    </span>
                    {currentQuestion?.is_follow_up && (
                      <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[9px] font-mono font-semibold uppercase tracking-wider text-amber-300">
                        Adaptive Escalation
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-slate-200">
                    {currentQuestion?.target_competency || 'System Architecture'}
                  </span>
                </div>
              </div>

              {/* Audio reading dynamic state indicator & replay */}
              <div className="flex items-center gap-2">
                {isAiSpeaking ? (
                  <div className="flex items-center gap-1.5 rounded-full bg-indigo-950/40 border border-indigo-500/30 px-3 py-1 text-[11px] font-mono text-indigo-300">
                    {/* Animated speech wave bars */}
                    <div className="flex items-center gap-0.5 h-3">
                      {[0.4, 1.0, 0.7, 1.2, 0.5, 0.9].map((scale, i) => (
                        <span
                          key={i}
                          className="w-1 bg-indigo-400 rounded-full animate-pulse"
                          style={{
                            height: `${Math.max(4, Math.round(12 * scale))}px`,
                            animationDelay: `${i * 120}ms`,
                          }}
                        />
                      ))}
                    </div>
                    <span>AI Speaking...</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleReplayQuestion}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition"
                  >
                    <Volume2 className="h-3.5 w-3.5 text-indigo-400" />
                    <span>Listen Again</span>
                  </button>
                )}
              </div>
            </div>

            {/* Question Text with Live Reading Highlight Animation */}
            <div className="relative">
              <h3 className="text-base sm:text-lg font-normal leading-relaxed text-slate-100 tracking-wide">
                <span className="sr-only">&quot;{currentQuestion?.question}&quot;</span>
                <span aria-hidden="true">
                  <span>&quot;</span>
                  {questionWords.map((word, idx) => {
                    const isCurrent = isAiSpeaking && idx === activeReadingWordIndex
                    const isPast = isAiSpeaking && idx < activeReadingWordIndex

                    return (
                      <span
                        key={idx}
                        className={`inline-block mr-1.5 transition-all duration-200 ${
                          isCurrent
                            ? 'text-transparent bg-gradient-to-r from-indigo-300 via-cyan-300 to-emerald-300 bg-clip-text font-semibold scale-105 underline decoration-indigo-400 decoration-2 underline-offset-4 drop-shadow-[0_0_12px_rgba(99,102,241,0.5)]'
                            : isPast
                            ? 'text-slate-100 font-medium'
                            : isAiSpeaking
                            ? 'text-slate-400/80'
                            : 'text-slate-100'
                        }`}
                      >
                        {word}
                      </span>
                    )
                  })}
                  <span>&quot;</span>
                </span>
              </h3>
            </div>

            {/* "Show Me Your Own Code" Live GitHub Snippet Card */}
            {currentQuestion?.code_context?.code && (
              <div
                data-testid="live-code-context-card"
                className="rounded-2xl border border-cyan-500/30 bg-[#070b14] overflow-hidden shadow-lg"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-900/80 px-3.5 py-2 text-[11px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <Code2 className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                    <span className="font-mono font-semibold text-cyan-300 truncate">
                      {currentQuestion.code_context.repo || 'GitHub Repository'}
                    </span>
                    <span className="text-slate-500">/</span>
                    <span className="font-mono text-slate-200 truncate">
                      {currentQuestion.code_context.file_path}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                    {currentQuestion.code_context.language && (
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 uppercase text-slate-300">
                        {currentQuestion.code_context.language}
                      </span>
                    )}
                    <span className="rounded bg-cyan-500/15 border border-cyan-500/30 px-1.5 py-0.5 text-cyan-300">
                      L{currentQuestion.code_context.start_line || 1}–{currentQuestion.code_context.end_line || 20}
                    </span>
                    <span className="rounded bg-slate-800/90 px-1.5 py-0.5 text-slate-400">
                      Read-Only
                    </span>
                  </div>
                </div>
                <pre className="max-h-56 overflow-auto p-3 text-[11px] leading-relaxed font-mono text-slate-200 cl-scrollbar select-text">
                  {String(currentQuestion.code_context.code)
                    .split('\n')
                    .map((lineText, idx) => (
                      <div key={idx} className="flex gap-3">
                        <span className="w-7 shrink-0 select-none text-right text-slate-600">
                          {(currentQuestion.code_context.start_line || 1) + idx}
                        </span>
                        <span className="whitespace-pre">{lineText}</span>
                      </div>
                    ))}
                </pre>
                {currentQuestion.code_context.focus_hint && (
                  <div className="border-t border-slate-800/70 bg-slate-900/40 px-3.5 py-1.5 text-[11px] text-slate-400">
                    {currentQuestion.code_context.focus_hint}
                  </div>
                )}
              </div>
            )}

            {/* Assessment Focus & Resume Evidence */}
            <div className="space-y-2 pt-1">
              {currentQuestion?.assessment_objective && (
                <p className="text-xs text-slate-400 leading-relaxed">
                  <strong className="text-slate-300 font-mono text-[10px] uppercase tracking-wider block mb-0.5">
                    Assessment Focus:
                  </strong>
                  {currentQuestion.assessment_objective}
                </p>
              )}

              {currentQuestion?.supporting_resume_evidence && (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3 text-xs text-slate-300 transition">
                  <div
                    className="flex items-center justify-between cursor-pointer"
                    onClick={() => setEvidenceExpanded((v) => !v)}
                  >
                    <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-indigo-300 font-semibold">
                      <FileText className="h-3.5 w-3.5" />
                      Grounded In Your Resume
                    </span>
                    <button type="button" className="text-slate-400 hover:text-white">
                      {evidenceExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  {evidenceExpanded && (
                    <p className="mt-1.5 text-xs text-slate-300 leading-snug">
                      {currentQuestion.supporting_resume_evidence}
                    </p>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* 2. Candidate Dialogue & Response Terminal */}
          <section className="rounded-3xl border border-slate-800/90 bg-[#0b0e17]/90 p-5 sm:p-6 shadow-2xl backdrop-blur-xl space-y-3.5">
            {/* Header: Response Status & Dictation Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-200">
                  Candidate Response
                </span>

                {/* Voice Status Indicator Pill */}
                <div
                  className={`flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium border ${
                    isCandidateSpeaking
                      ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-400'
                      : isListening
                      ? 'border-amber-500/40 bg-amber-950/30 text-amber-300'
                      : 'border-slate-800 bg-slate-900/60 text-slate-400'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isCandidateSpeaking
                        ? 'bg-emerald-400 animate-pulse'
                        : isListening
                        ? 'bg-amber-400'
                        : 'bg-slate-500'
                    }`}
                  />
                  <span>
                    {isCandidateSpeaking
                      ? 'Hearing Your Voice (Speaking)'
                      : isListening
                      ? 'Mic Active • Dictate or Type'
                      : 'Microphone paused'}
                  </span>
                </div>
              </div>

              {/* Dictation Controls */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={isListening ? stopListening : startListening}
                  className={`flex items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-medium border transition ${
                    isListening
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                      : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  {isListening ? (
                    <>
                      <MicOff className="h-3 w-3" />
                      Pause Mic
                    </>
                  ) : (
                    <>
                      <Mic className="h-3 w-3 text-emerald-400" />
                      Start Mic
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleClearAnswer}
                  className="flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs text-slate-400 hover:text-white hover:bg-slate-800 transition"
                  title="Clear Answer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Clear
                </button>
              </div>
            </div>

            {/* Answer Textarea with Live Streaming Sync */}
            <div className="relative">
              <textarea
                value={displayedAnswer}
                onChange={(e) => setCandidateAnswer(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Speak clearly into your microphone, or type and edit your answer directly here..."
                rows={5}
                className="w-full resize-y rounded-2xl border border-slate-800 bg-slate-950/80 p-4 text-xs sm:text-sm leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 focus:outline-none transition shadow-inner font-sans cl-scrollbar"
              />

              {/* Real-time Voice Stream Preview Ribbon */}
              {interimTranscript && isListening && (
                <div className="mt-1 flex items-center gap-2 rounded-xl border border-dashed border-emerald-500/40 bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-300 italic animate-pulse">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping shrink-0" />
                  <span className="font-semibold text-emerald-400 not-italic font-mono text-[11px]">
                    Live Voice Stream:
                  </span>
                  <span className="truncate">"{interimTranscript}"</span>
                </div>
              )}
            </div>

            {/* Submission Error Banner */}
            {submitError && (
              <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-950/30 p-3 text-xs text-red-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            {/* Dialogue Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-3 text-xs text-slate-400 font-mono">
                <span className="font-semibold text-slate-300">{wordCount} words</span>
                <span className="text-slate-600">•</span>
                <span className="hidden sm:inline-block text-slate-400 text-[11px]">
                  STAR Method: Situation, Task, Action, Result
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSubmitAnswer}
                  className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 px-6 py-2.5 text-xs font-semibold text-white shadow-xl shadow-indigo-500/20 hover:from-indigo-500 hover:to-indigo-400 disabled:opacity-50 transition"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Evaluating & Saving...
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      Submit Answer
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>

          {/* Slide-out Technical Scratchpad */}
          {scratchpadOpen && (
            <section className="rounded-3xl border border-slate-800 bg-[#0b0e17]/95 p-4 shadow-2xl backdrop-blur-xl space-y-2 animate-fade-in">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-mono font-semibold uppercase tracking-wider text-indigo-400">
                  Candidate Scratchpad & Code Workspace
                </span>
                <span className="text-[10px]">Notes are submitted with your answer</span>
              </div>
              <textarea
                value={scratchpadText}
                onChange={(e) => setScratchpadText(e.target.value)}
                placeholder="Write code snippets, architectural trade-offs, or algorithm outlines here..."
                rows={4}
                className="w-full font-mono text-xs rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-slate-200 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none cl-scrollbar"
              />
            </section>
          )}
        </div>
      </main>

      {/* 4. Floating Picture-in-Picture Studio Camera Monitor (Bottom-Right or Bottom-Left) */}
      <aside
        className={`fixed z-40 transition-all duration-300 ${
          cameraPosition === 'bottom-left' ? 'bottom-5 left-5' : 'bottom-5 right-5'
        } w-64 sm:w-72 md:w-80 aspect-video rounded-2xl border border-slate-700/80 bg-slate-950/95 shadow-2xl backdrop-blur-2xl overflow-hidden`}
        aria-label="Candidate Camera Feed"
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`h-full w-full object-cover scale-x-[-1] transition-opacity duration-300 ${
            isCameraOn ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Camera Off Placeholder */}
        {!isCameraOn && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-500 bg-slate-950">
            <VideoOff className="h-8 w-8 mb-1 opacity-50" />
            <span className="text-xs font-medium">Camera Feed Paused</span>
          </div>
        )}

        {/* Reticle Guide */}
        {isCameraOn && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className={`relative h-32 w-28 rounded-2xl border transition-all duration-300 ${
                faceCount > 1
                  ? 'border-red-500 bg-red-500/10 shadow-[0_0_20px_rgba(239,68,68,0.5)] animate-pulse'
                  : isFaceAligned && faceCount === 1
                  ? 'border-emerald-400/40'
                  : 'border-white/15'
              }`}
            >
              <span className={`absolute -top-1 -left-1 h-2.5 w-2.5 border-t-2 border-l-2 ${faceCount > 1 ? 'border-red-500' : 'border-emerald-400'}`} />
              <span className={`absolute -top-1 -right-1 h-2.5 w-2.5 border-t-2 border-r-2 ${faceCount > 1 ? 'border-red-500' : 'border-emerald-400'}`} />
              <span className={`absolute -bottom-1 -left-1 h-2.5 w-2.5 border-b-2 border-l-2 ${faceCount > 1 ? 'border-red-500' : 'border-emerald-400'}`} />
              <span className={`absolute -bottom-1 -right-1 h-2.5 w-2.5 border-b-2 border-r-2 ${faceCount > 1 ? 'border-red-500' : 'border-emerald-400'}`} />
            </div>
          </div>
        )}

        {/* Top-Left: Camera Broadcast & Face Verification Pill */}
        <div className="absolute top-2 left-2 flex items-center gap-1.5 rounded-full bg-black/85 px-2.5 py-0.5 text-[10px] backdrop-blur-md border border-white/10 shadow-lg">
          {registeredFace?.snapshotUrl && (
            <img
              src={registeredFace.snapshotUrl}
              alt="Candidate"
              className="h-3.5 w-3.5 rounded-full object-cover border border-emerald-400"
            />
          )}
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              !isCameraOn
                ? 'bg-slate-500'
                : faceCount > 1
                ? 'bg-red-500 animate-pulse'
                : faceCount === 1
                ? 'bg-emerald-400'
                : 'bg-amber-400'
            }`}
          />
          <span
            className={`font-mono text-[9px] ${
              faceCount > 1
                ? 'text-red-400 font-bold'
                : faceCount === 1
                ? 'text-emerald-300'
                : 'text-slate-300'
            }`}
          >
            {!isCameraOn
              ? 'Paused'
              : faceCount > 1
              ? `ALERT: Multiple Faces (${faceCount})`
              : faceCount === 1
              ? (registeredFace ? 'Candidate Verified' : '1 Face Verified')
              : 'Face Out of View'}
          </span>
        </div>

        {/* Prominent Multi-Face Alert Overlay Bar */}
        {isCameraOn && faceCount > 1 && (
          <div className="absolute top-9 left-2 right-2 rounded-xl border border-red-500/50 bg-red-600/95 p-1.5 text-center text-[10px] font-bold text-white shadow-2xl backdrop-blur-md animate-pulse">
            ⚠️ INTEGRITY ALERT: Multiple Faces Detected in Camera Frame! Ensure only the candidate is present.
          </div>
        )}

        {/* Top-Right: Camera Mirror Controls & Position Swap */}
        <div className="absolute top-2 right-2 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCameraPosition((p) => (p === 'bottom-right' ? 'bottom-left' : 'bottom-right'))}
            className="rounded-full p-1.5 backdrop-blur-md border border-white/15 bg-black/60 text-slate-300 hover:text-white hover:bg-black/90 transition"
            title={cameraPosition === 'bottom-right' ? 'Dock Camera Bottom-Left' : 'Dock Camera Bottom-Right'}
          >
            <ArrowLeftRight className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={toggleMic}
            className={`rounded-full p-1.5 backdrop-blur-md border transition ${
              isMicOn
                ? 'border-white/15 bg-black/60 text-white hover:bg-black/90'
                : 'border-red-500/50 bg-red-500 text-white'
            }`}
            title={isMicOn ? 'Mute Microphone' : 'Unmute Microphone'}
          >
            {isMicOn ? <Mic className="h-3 w-3" /> : <MicOff className="h-3 w-3" />}
          </button>

          <button
            type="button"
            onClick={toggleCamera}
            className={`rounded-full p-1.5 backdrop-blur-md border transition ${
              isCameraOn
                ? 'border-white/15 bg-black/60 text-white hover:bg-black/90'
                : 'border-red-500/50 bg-red-500 text-white'
            }`}
            title={isCameraOn ? 'Turn Off Camera' : 'Turn On Camera'}
          >
            {isCameraOn ? <Video className="h-3 w-3" /> : <VideoOff className="h-3 w-3" />}
          </button>
        </div>

        {/* Bottom-Left: Calibrated Audio VU Meter */}
        <div className="absolute bottom-2 left-2 flex items-center gap-2 rounded-full bg-black/85 px-2.5 py-0.5 text-xs backdrop-blur-md border border-white/10 shadow-lg">
          <Mic className={`h-3 w-3 shrink-0 ${isCandidateSpeaking ? 'text-emerald-400' : 'text-slate-400'}`} />

          <div className="flex items-center gap-0.5 h-2.5 w-12">
            {[0.2, 0.4, 0.6, 0.8, 1.0, 1.2, 1.4].map((mult, i) => {
              const threshold = (i + 1) * 14
              const isActive = audioLevel >= threshold
              return (
                <span
                  key={i}
                  className={`w-0.5 rounded-sm transition-all duration-75 ${
                    isActive
                      ? i >= 5
                        ? 'bg-red-400 h-2.5'
                        : i >= 3
                        ? 'bg-amber-400 h-2'
                        : 'bg-emerald-400 h-1.5'
                      : 'bg-slate-700/60 h-1'
                  }`}
                />
              )
            })}
          </div>

          <span className="text-[9px] font-mono text-slate-300 min-w-[24px]">
            {audioLevel}%
          </span>
        </div>
      </aside>

      {/* Integrity Violation Warning Modal */}
      {activeWarning && !isDisqualified && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-fade-in"
        >
          <div className="max-w-lg w-full rounded-3xl border border-amber-500/40 bg-[#0d111a] p-6 shadow-2xl space-y-4 text-slate-100">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/20 border border-amber-500/40 text-amber-400 shrink-0">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div>
                <span className="rounded-full bg-amber-500/20 border border-amber-500/40 px-2.5 py-0.5 text-[10px] font-mono font-bold uppercase tracking-wider text-amber-400">
                  Proctor Warning {activeWarning.count} of 3
                </span>
                <h3 className="text-base font-bold text-white mt-0.5">
                  Proctored Environment Alert
                </h3>
              </div>
            </div>

            <div className="rounded-2xl border border-amber-500/30 bg-amber-950/20 p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-amber-400">
                <span>Detected: {activeWarning.type}</span>
                <span className="font-mono text-[10px] text-amber-500">{activeWarning.timestamp}</span>
              </div>
              <p className="text-xs text-amber-200/90 leading-relaxed">
                {activeWarning.message}
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-[11px] text-slate-400 leading-relaxed">
              <span className="font-mono font-semibold text-amber-400 block mb-0.5">
                Rule Reminder:
              </span>
              Full focus is required on this window. Tab switches, window minimization, or launching external tools are counted as violations. Exceeding 3 warnings triggers immediate disqualification and ejection from the interview.
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setActiveWarning(null)}
                className="w-full sm:w-auto rounded-xl bg-amber-500 px-5 py-2.5 text-xs font-semibold text-black hover:bg-amber-400 transition shadow-lg"
              >
                I Understand — Return to Interview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Lockdown Security Enforcement Modal */}
      {showFullscreenPrompt && mode === 'proctored' && !isDisqualified && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-4 animate-fade-in"
        >
          <div className="max-w-md w-full rounded-3xl border border-red-500/50 bg-[#0d111a] p-6 shadow-2xl space-y-4 text-slate-100 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/20 border border-red-500/40 text-red-400">
              <Lock className="h-7 w-7" />
            </div>

            <div>
              <span className="rounded-full bg-red-500/20 border border-red-500/40 px-2.5 py-0.5 text-[10px] font-mono font-bold uppercase tracking-wider text-red-400">
                Security Lockdown Required
              </span>
              <h3 className="text-lg font-bold text-white mt-1.5 tracking-tight">
                Fullscreen Mode Required
              </h3>
              <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                Proctored examinations mandate fullscreen mode throughout the test. Exiting fullscreen, minimizing, or shortening the browser window is logged as a security violation.
              </p>
            </div>

            <div className="rounded-xl border border-red-500/25 bg-red-950/20 p-3 text-xs text-red-300 font-mono">
              Display Lockdown Enforcement Active
            </div>

            <button
              type="button"
              onClick={handleReenterFullscreen}
              className="w-full rounded-xl bg-red-600 py-3 text-xs font-semibold text-white hover:bg-red-500 shadow-xl transition flex items-center justify-center gap-2"
            >
              <Maximize2 className="h-4 w-4" />
              <span>Enter Fullscreen & Resume</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
