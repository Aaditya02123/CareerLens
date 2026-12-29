import { readPrivacy } from '../../services/api/personal'
import { cleanDictation } from '../../hooks/cleanDictation'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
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
import { useAnswerAudio } from '../../hooks/useAnswerAudio'
import { useSpeechRecognition } from '../../hooks/useSpeechRecognition'
import { useSpeechSynthesis } from '../../hooks/useSpeechSynthesis'
import { useAudioMeter } from '../../hooks/useAudioMeter'
import { useCameraMonitor, insideGuide } from '../../hooks/useCameraMonitor'
import { useFaceDetection } from '../../hooks/useFaceDetection'
import {
  recordProctoringEvent,
  requestAdaptiveDecision,
  submitInterviewAnswer,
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
  if (!getIsFullscreen()) return
  try {
    if (document.exitFullscreen) {
      await document.exitFullscreen()
    } else if (document.webkitExitFullscreen) {
      await document.webkitExitFullscreen()
    } else if (document.msExitFullscreen) {
      await document.msExitFullscreen()
    } else if (document.mozCancelFullScreen) {
      await document.mozCancelFullScreen()
    }
  } catch {
    // Ignore
  }
}

export default function LiveInterviewRoom({
  session,
  resumeTitle = '',
  mode = 'practice', // 'practice' | 'proctored'
  responseFormat = 'voice', // 'text' | 'voice'
  stream = null,
  registeredFace = null,
  onAnswerSaved,
  onFinish,
  onExit,
}) {
  const videoRef = useRef(null)
  const hasSpokenQuestionRef = useRef({})
  const leaving = useRef(false)
  const prevTranscriptRef = useRef('')
  const lastFaceViolationTimeRef = useRef(0)
  const lastResizeViolationTimeRef = useRef(0)
  const readingIntervalRef = useRef(null)

  const [activeStream, setActiveStream] = useState(stream)
  const activeStreamRef = useRef(activeStream)

  useEffect(() => {
    activeStreamRef.current = activeStream
  }, [activeStream])

  const [activeQuestionIndex, setActiveQuestionIndex] = useState(() =>
    Math.max(0, session?.questions?.findIndex(q => q.id === session?.next_question?.id) ?? 0))
  const [candidateAnswer, setCandidateAnswer] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submissionFeedback, setSubmissionFeedback] = useState(null)
  const [scratchpadOpen, setScratchpadOpen] = useState(false)
  const [scratchpadText, setScratchpadText] = useState('')
  const [proctorFlagsCount, setProctorFlagsCount] = useState(0)
  const [isCameraOn, setIsCameraOn] = useState(true)
  const [micEnabled, setIsMicOn] = useState(responseFormat === 'voice')
  const [consent, setConsent] = useState(false)
  const isMicOn = micEnabled && consent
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
    chunk = cleanDictation(chunk, true)
    if (chunk) {
      setCandidateAnswer((prev) => (prev ? `${prev.trim()} ${chunk.trim()}` : chunk.trim()))
    }
  }, [])

  const {
    isListening,
    interimTranscript,
    startListening: beginSpeech,
    stopListening,
    resetTranscript,
  } = useSpeechRecognition({ onFinalChunk: handleFinalChunk })

  const startListening = useCallback(() => {
    if (consent) beginSpeech()
  }, [beginSpeech, consent])

  useEffect(() => {
    let active = true
    let revision = 0
    let expiry
    function disable() {
      setConsent(false)
      stopListening()
    }
    async function refresh() {
      const check = ++revision
      const policy = await readPrivacy().catch(() => null)
      if (!active || check !== revision) return
      clearTimeout(expiry)
      const remaining = policy?.expires * 1000 - Date.now()
      if (!policy?.audio || !(remaining > 0)) return disable()
      setConsent(true)
      expiry = setTimeout(disable, Math.min(remaining, 90000))
    }
    refresh()
    const timer = setInterval(refresh, 60000)
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('careerlens-privacy') : null
    if (channel) channel.onmessage = refresh
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      clearInterval(timer)
      clearTimeout(expiry)
      channel?.close()
      window.removeEventListener('focus', refresh)
    }
  }, [stopListening])

  const { isSpeaking: isAiSpeaking, speak, cancel: cancelAiSpeech } =
    useSpeechSynthesis()

  const { audioLevel, isSpeaking: isCandidateSpeaking } = useAudioMeter(activeStream)

  const monitoring = responseFormat !== 'text' && !isDisqualified && !interviewComplete
  const vision = useCameraMonitor(videoRef, monitoring && isCameraOn)
  const fallback = useFaceDetection({
    videoRef,
    isEnabled: monitoring && isCameraOn && vision?.count == null,
    intervalMs: 500,
    checkAlignment: insideGuide,
  })
  const faceCount = vision?.count ?? fallback.faceCount
  const isFaceAligned = vision?.aligned ?? fallback.isFaceAligned
  const detectedObject = isCameraOn ? vision?.object : ''
  const phoneVisible = detectedObject === 'cell phone'
  const hasSample = vision?.count != null || fallback.isDetecting || fallback.faceCount > 0
  const outOfView = !isCameraOn || (hasSample && (faceCount === 0 || (faceCount === 1 && !isFaceAligned)))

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

  // Proctoring violation handler (strictly active in proctored mode only)
  const triggerProctoringViolation = useCallback(
    (violationType, violationLabel) => {
      if (leaving.current || isDisqualified || interviewComplete || mode !== 'proctored') return

      const now = Date.now()
      if (now - lastViolationTimeRef.current < 1200 &&
          !['no_face', 'phone_detected'].includes(violationType)) return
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
        if (violationType === 'no_face') {
          warningMessage = 'Your face was outside the camera guide for 5 seconds. Keep your camera on and return your face to the green box before continuing.'
        } else if (violationType === 'phone_detected') {
          warningMessage = 'A mobile phone was detected in the camera view. Put it away and keep the workspace clear for the rest of the interview.'
        } else if (violationType === 'multiple_faces') {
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
    leaving.current = false
    if (!getIsFullscreen()) {
      void requestAppFullscreen().then(() => {
        if (leaving.current) void exitAppFullscreen()
      })
    }
    return () => {
      leaving.current = true
      // StrictMode immediately remounts the effect during development.
      queueMicrotask(() => { if (leaving.current) void exitAppFullscreen() })
    }
  }, [])

  useEffect(() => {
    if (isDisqualified || interviewComplete) {
      leaving.current = true
      void exitAppFullscreen()
    }
  }, [isDisqualified, interviewComplete])

  async function leaveRoom(callback) {
    leaving.current = true
    await exitAppFullscreen()
    callback?.()
  }

  // Fullscreen change listener
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFull = getIsFullscreen()
      setIsFullscreenActive(isFull)
      if (!leaving.current && !isFull && mode === 'proctored' && !isDisqualified && !interviewComplete) {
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

  // Keep one deadline per continuous absence, even as timer ticks re-render the room.
  const reportCameraIssue = useEffectEvent(triggerProctoringViolation)
  const enforceCamera = monitoring && mode === 'proctored'
  useEffect(() => {
    if (!enforceCamera || !outOfView) return
    const deadline = setTimeout(() => reportCameraIssue('no_face', 'Face Out of View for 5 Seconds'), 5000)
    return () => clearTimeout(deadline)
  }, [enforceCamera, outOfView])

  useEffect(() => {
    if (enforceCamera && phoneVisible) reportCameraIssue('phone_detected', 'Mobile Phone Detected')
  }, [enforceCamera, phoneVisible])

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
  const pendingSpeech = cleanDictation(interimTranscript)
  const displayedAnswer = pendingSpeech
    ? (candidateAnswer ? `${candidateAnswer.trim()} ${pendingSpeech}` : pendingSpeech)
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

      if (responseFormat === 'text') {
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
  }, [stream, responseFormat])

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
  }, [activeQuestionIndex])

  // Proctoring Telemetry Listeners (only active in Proctored Mode; Coaching stays private)
  useEffect(() => {
    if (!session?.id || mode !== 'proctored') return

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
  }, [session?.id, mode, currentQuestion?.question_order, triggerProctoringViolation])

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
    setEditedQuestion(null)
    audio.clear()
    setCandidateAnswer('')
    resetTranscript()
    prevTranscriptRef.current = ''
  }

  const [editedQuestion, setEditedQuestion] = useState(null)
  const audio = useAnswerAudio(
    activeStream,
    currentQuestion?.id,
    consent && import.meta.env.VITE_INTERVIEW_ASR === 'deepgram' && responseFormat === 'voice'
      && !isDisqualified && !interviewComplete && editedQuestion !== currentQuestion?.id,
    isMicOn && !isAiSpeaking && !submitting
  )

  // Answer Submission Flow
  const handleSubmitAnswer = async () => {
    if (!currentQuestion || submitting) return

    const combinedAnswer = (
      displayedAnswer +
      (scratchpadText ? `\n\n[Candidate Scratchpad / Code]:\n${scratchpadText}` : '')
    ).trim()

    if (!combinedAnswer && !audio.hasAudio()) {
      setSubmitError('Please provide or speak your response before submitting.')
      return
    }

    setSubmitting(true)
    setSubmitError('')
    stopListening()
    cancelAiSpeech()

    try {
      const recording = await audio.finish()
      if (!recording && !combinedAnswer) throw new Error('No speech recorded. Please try again.')
      const updatedSession = await submitInterviewAnswer(
        session.id,
        currentQuestion.id,
        currentQuestion.question_order,
        combinedAnswer,
        ...(recording ? [{ recording, notes: scratchpadText }] : [])
      )

      const latestAnswer = updatedSession?.answers?.find(
        (answer) => answer.session_question_id === currentQuestion.id
      ) ?? updatedSession?.answers?.at(-1)

      let injectedFollowUp = false
      let totalAfterDecision = questions.length

      if (updatedSession?.status !== 'completed' && !currentQuestion.is_follow_up && typeof requestAdaptiveDecision === 'function') {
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

      if (latestAnswer?.id) onAnswerSaved?.(session.id, latestAnswer.id)
      setSubmissionFeedback({
        questionNumber: currentQuestion.question_order || activeQuestionIndex + 1,
        message: injectedFollowUp
          ? 'Answer accepted — CareerLens AI is escalating with a targeted follow-up!'
          : 'Response saved. Evaluation is in progress.',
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
      <div className="fixed inset-0 z-50 flex min-h-dvh items-center justify-center overflow-y-auto overscroll-contain bg-[var(--cl-bg)] p-6 text-[var(--cl-text)]">
        <div className="w-full max-w-2xl space-y-6 rounded-3xl border border-[var(--cl-danger)]/40 bg-[var(--cl-surface)] p-8 shadow-[var(--shadow-soft)]">
          <div className="flex items-center gap-4 border-b border-[var(--cl-border)] pb-5">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--cl-danger)]/35 bg-[var(--cl-danger-soft)] text-[var(--cl-danger)]">
              <ShieldAlert className="h-8 w-8" aria-hidden="true" />
            </div>
            <div>
              <span className="rounded-full border border-[var(--cl-danger)]/35 bg-[var(--cl-danger-soft)] px-2.5 py-0.5 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--cl-danger)]">
                Integrity Violation • Disqualified
              </span>
              <h2 className="mt-1 text-xl font-bold tracking-tight text-[var(--cl-danger)]">
                Live Assessment Terminated
              </h2>
            </div>
          </div>

          <div className="space-y-2 rounded-2xl border border-[var(--cl-danger)]/30 bg-[var(--cl-danger-soft)] p-5">
            <h4 className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--cl-danger)]">
              Disqualification Reason:
            </h4>
            <p className="text-sm font-medium leading-relaxed text-[var(--cl-text)]">
              {disqualificationReason}
            </p>
          </div>

          <div className="space-y-3">
            <h4 className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--cl-muted)]">
              Recorded Violation Audit Trail:
            </h4>
            <div className="cl-scrollbar max-h-60 space-y-2 overflow-y-auto overscroll-contain">
              {proctorViolations.map((v, idx) => (
                <div
                  key={v.id || idx}
                  className="flex items-center justify-between rounded-xl border border-[var(--cl-danger)]/25 bg-[var(--cl-surface-soft)] px-4 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2 text-[var(--cl-danger)]">
                    <span className="font-mono font-bold">#{idx + 1}</span>
                    <span className="text-[var(--cl-text)]">{v.type}</span>
                    <span className="text-xs text-[var(--cl-muted)]">
                      (Question {v.questionOrder})
                    </span>
                  </div>
                  <span className="font-mono text-xs text-[var(--cl-muted)]">
                    {v.timestamp}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-[var(--cl-border)] pt-4">
            <span className="text-xs text-[var(--cl-muted)]">
              Security incident has been logged in assessment audit report.
            </span>
            {onExit && (
              <button
                type="button"
                onClick={() => leaveRoom(onExit)}
                className="rounded-xl bg-[var(--cl-danger)] px-5 py-2.5 text-xs font-semibold text-[var(--cl-bg-dark)] transition hover:opacity-90"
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
      <div className="fixed inset-0 z-50 flex min-h-dvh items-center justify-center overflow-y-auto overscroll-contain bg-[var(--cl-bg)] p-6 text-[var(--cl-text)]">
        <div className="w-full max-w-2xl space-y-6 rounded-3xl border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-8 text-center shadow-[var(--shadow-soft)]">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-[var(--cl-success)]/35 bg-[var(--cl-success-soft)] text-[var(--cl-success)]">
            <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
          </div>

          <div>
            <span className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-[var(--cl-success)]">
              Interview Finished
            </span>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--cl-text)]">
              All Questions Recorded
            </h2>
            <p className="mt-2 text-sm text-[var(--cl-muted)]">
              Your responses are saved. Continue to review evaluated scores, exemplar STAR answers, and skill gaps.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-4 text-xs text-[var(--cl-muted)]">
            <div className="text-center">
              <span className="block text-base font-semibold text-[var(--cl-text)]">
                {questions.length} / {questions.length}
              </span>
              <span className="text-xs">Questions Answered</span>
            </div>
            <div className="border-x border-[var(--cl-border)] text-center">
              <span className="block font-mono text-base font-semibold text-[var(--cl-text)]">
                {formatTimer(elapsedSeconds)}
              </span>
              <span className="text-xs">Total Time</span>
            </div>
            <div className="text-center">
              <span className="block text-base font-semibold text-[var(--cl-text)]">
                {proctorFlagsCount === 0 ? '100% Clean' : `${proctorFlagsCount} Flags`}
              </span>
              <span className="text-xs">Integrity Audit</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => leaveRoom(() => onFinish(session.id))}
            className="w-full cv6-btn cv6-btn--dark bg-[var(--cl-accent)] py-3.5 text-sm font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)]"
          >
            View Performance Summary, Better Answers &amp; Skill Gaps
          </button>
        </div>
      </div>
    )
  }

  // 3. Immersive Single Fullscreen Stage (Dynamic viewport + WCAG-AA Ink & Teal tokens)
  return (
    <div data-theme="dark" className="fixed inset-0 z-50 flex h-dvh w-full flex-col overflow-hidden select-none bg-[#070707] text-white">
      {/* Top Cockpit Header */}
      <header className="relative z-10 flex items-center justify-between gap-4 border-b border-[var(--cl-border)] bg-[var(--cl-surface)] px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--cl-accent)]/35 bg-[var(--cl-accent-soft)] text-[var(--cl-accent)]">
            <Radio className="h-4 w-4" aria-hidden="true" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold uppercase tracking-wider text-[var(--cl-accent)]">
                Live AI Interview Room
              </span>
              {resumeTitle && (
                <span className="hidden max-w-xs truncate rounded-md border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-2 py-0.5 text-xs font-medium text-[var(--cl-text-soft)] sm:inline">
                  {resumeTitle}
                </span>
              )}
            </div>
            <h2 className="flex items-center gap-2 truncate text-xs font-semibold text-[var(--cl-text)]">
              <span>Question {activeQuestionIndex + 1} of {questions.length}</span>
              {currentQuestion?.target_competency && (
                <span className="hidden font-normal text-[var(--cl-muted)] md:inline">
                  • {currentQuestion.target_competency}
                </span>
              )}
            </h2>
          </div>
        </div>

        {/* Center: Stepper & Clocks */}
        <div className="hidden items-center gap-3 lg:flex">
          <div className="flex items-center gap-1.5 rounded-full border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-3 py-1">
            {questions.map((q, idx) => {
              const isPast = idx < activeQuestionIndex
              const isCurr = idx === activeQuestionIndex
              return (
                <span
                  key={q.id || idx}
                  className={`h-2 rounded-full transition-all duration-300 ${
                    isPast
                      ? 'w-5 bg-[var(--cl-success)]'
                      : isCurr
                      ? 'w-8 bg-[var(--cl-accent)]'
                      : 'w-2 bg-[var(--cl-border-strong)]'
                  }`}
                  title={`Question ${idx + 1}`}
                />
              )
            })}
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-3 py-1 font-mono text-xs text-[var(--cl-text)]">
            <Clock className="h-3.5 w-3.5 text-[var(--cl-muted)]" aria-hidden="true" />
            <span>Q: {formatTimer(questionElapsedSeconds)}</span>
            <span className="text-[var(--cl-border-strong)]">|</span>
            <span className="text-[var(--cl-muted)]">Total: {formatTimer(elapsedSeconds)}</span>
          </div>
        </div>

        {/* Right: Mode Pill & Controls */}
        <div className="flex shrink-0 items-center gap-2">
          {mode === 'proctored' ? (
            <div
              className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1 font-mono text-xs font-medium ${
                proctorViolations.length > 0
                  ? 'border-[var(--cl-danger)]/40 bg-[var(--cl-danger-soft)] text-[var(--cl-danger)]'
                  : 'border-[var(--cl-success)]/35 bg-[var(--cl-success-soft)] text-[var(--cl-success)]'
              }`}
            >
              {proctorViolations.length > 0 ? (
                <>
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{proctorViolations.length} / 3 Warnings Used</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Verified Clean (0/3 Warnings)</span>
                  <span className="sm:hidden">0/3 Safe</span>
                </>
              )}
            </div>
          ) : (
            <span className="rounded-xl border border-[var(--cl-accent)]/30 bg-[var(--cl-accent-soft)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--cl-accent)]">
              {responseFormat === 'text' ? 'Typed Practice' : 'Coaching Mode'}
            </span>
          )}

          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreenActive ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            className="flex items-center gap-1 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-2 text-xs text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
          >
            {isFullscreenActive ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setScratchpadOpen((o) => !o)}
            aria-pressed={scratchpadOpen}
            className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-mono text-xs transition ${
              scratchpadOpen
                ? 'border-[var(--cl-accent)] bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)]'
                : 'border-[var(--cl-border)] bg-[var(--cl-surface-soft)] text-[var(--cl-text)] hover:border-[var(--cl-accent)]'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Scratchpad</span>
          </button>

          {onExit && (
            <button
              type="button"
              onClick={() => leaveRoom(onExit)}
              className="rounded-xl border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] px-3 py-1.5 text-xs font-medium text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
            >
              Exit Room
            </button>
          )}
        </div>
      </header>

      {/* Submission Feedback Toast Banner */}
      {submissionFeedback && (
        <div role="status" className="relative z-20 mx-auto mt-2 w-full max-w-xl px-4">
          <div className="flex items-center justify-between rounded-2xl border border-[var(--cl-success)]/40 bg-[var(--cl-success-soft)] px-4 py-2.5 text-xs text-[var(--cl-success)] shadow-sm">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                <strong>Question {submissionFeedback.questionNumber} Accepted!</strong>{' '}
                {submissionFeedback.message}
              </span>
            </div>
            <span className="font-mono text-xs">Next Question...</span>
          </div>
        </div>
      )}

      {/* Main Conversational Stage */}
      <main className="cl-scrollbar relative z-10 flex flex-1 flex-col justify-between overflow-y-auto overscroll-contain px-4 py-4 sm:py-6">
        <div className="mx-auto w-full max-w-4xl space-y-4">
          {/* 1. Question Prompt Card */}
          <section className="relative space-y-4 overflow-hidden rounded-3xl border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cl-border)] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--cl-accent)]/30 bg-[var(--cl-accent-soft)] text-[var(--cl-accent)]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold uppercase tracking-wider text-[var(--cl-accent)]">
                      Interview prompt
                    </span>
                    <span className="font-mono text-xs text-[var(--cl-muted)]">
                      • {activeQuestionIndex + 1} of {questions.length}
                    </span>
                    {currentQuestion?.is_follow_up && (
                      <span className="rounded-full border border-[var(--cl-warning)]/40 bg-[var(--cl-warning-soft)] px-2 py-0.5 text-xs font-medium text-[var(--cl-warning)]">
                        Adaptive Escalation
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-[var(--cl-text)]">
                    {currentQuestion?.target_competency || 'System Architecture'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {isAiSpeaking ? (
                  <div className="flex items-center gap-1.5 rounded-full border border-[var(--cl-accent)]/35 bg-[var(--cl-accent-soft)] px-3 py-1 font-mono text-xs text-[var(--cl-accent)]">
                    <div className="flex h-3 items-center gap-0.5" aria-hidden="true">
                      {[0.4, 1.0, 0.7, 1.2, 0.5, 0.9].map((scale, i) => (
                        <span
                          key={i}
                          className="w-1 animate-pulse rounded-full bg-[var(--cl-accent)]"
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
                    className="flex items-center gap-1.5 rounded-xl border border-[var(--cl-border-strong)] bg-[var(--cl-surface-soft)] px-3 py-1.5 text-xs font-medium text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
                  >
                    <Volume2 className="h-3.5 w-3.5 text-[var(--cl-accent)]" aria-hidden="true" />
                    <span>Listen Again</span>
                  </button>
                )}
              </div>
            </div>

            {/* Question Heading — primary readable element */}
            <div className="relative">
              <h3 className="text-xl font-semibold leading-snug tracking-tight text-[var(--cl-text)] sm:text-2xl">
                <span className="sr-only">&quot;{currentQuestion?.question}&quot;</span>
                <span aria-hidden="true">
                  <span>&quot;</span>
                  {questionWords.map((word, idx) => {
                    const isCurrent = isAiSpeaking && idx === activeReadingWordIndex
                    const isPast = isAiSpeaking && idx < activeReadingWordIndex

                    return (
                      <span
                        key={idx}
                        className={`mr-1.5 inline-block transition-all duration-150 ${
                          isCurrent
                            ? 'font-bold text-[var(--cl-accent)] underline decoration-[var(--cl-accent)] decoration-2 underline-offset-4'
                            : isPast
                            ? 'font-medium text-[var(--cl-text)]'
                            : isAiSpeaking
                            ? 'text-[var(--cl-muted)]'
                            : 'text-[var(--cl-text)]'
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

            {/* Live GitHub Snippet Card with semantic <figure>/<figcaption>/<pre><code> */}
            {currentQuestion?.code_context?.code && (
              <figure
                data-testid="live-code-context-card"
                className="overflow-hidden rounded-2xl border border-[var(--cl-border-strong)] bg-[#0E171A] text-[#EFF6F5] shadow-sm"
                style={{ colorScheme: 'dark' }}
              >
                <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#162326] px-3.5 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <Code2 className="h-3.5 w-3.5 shrink-0 text-[#69D7D0]" aria-hidden="true" />
                    <span className="truncate font-mono font-semibold text-[#69D7D0]">
                      {currentQuestion.code_context.repo || 'GitHub Repository'}
                    </span>
                    <span className="text-[#849D9F]">/</span>
                    <span className="truncate font-mono text-[#EFF6F5]">
                      {currentQuestion.code_context.file_path} {currentQuestion.code_context.commit_sha?.slice(0, 10)}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 font-mono text-xs">
                    {currentQuestion.code_context.language && (
                      <span className="rounded bg-white/10 px-1.5 py-0.5 uppercase text-[#D3E3E2]">
                        {currentQuestion.code_context.language}
                      </span>
                    )}
                    <span className="rounded border border-[#69D7D0]/35 bg-[#69D7D0]/15 px-1.5 py-0.5 text-[#69D7D0]">
                      L{currentQuestion.code_context.start_line || 1}–{currentQuestion.code_context.end_line || 20}
                    </span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[#AEC3C3]">
                      Read-Only
                    </span>
                  </div>
                </figcaption>
                <pre
                  role="region"
                  aria-label={`${currentQuestion.code_context.file_path || 'Code'} snippet`}
                  tabIndex={0}
                  className="cl-scrollbar max-h-56 overflow-auto p-3 font-mono text-xs leading-relaxed text-[#EFF6F5] select-text"
                >
                  <code>
                    {String(currentQuestion.code_context.code)
                      .split('\n')
                      .map((lineText, idx) => (
                        <div key={idx} className="flex gap-3">
                          <span className="w-7 shrink-0 select-none text-right text-[#849D9F]">
                            {(currentQuestion.code_context.start_line || 1) + idx}
                          </span>
                          <span className={currentQuestion.code_context.structural ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}>{lineText}</span>
                        </div>
                      ))}
                  </code>
                </pre>
                {currentQuestion.code_context.focus_hint && (
                  <div className="border-t border-white/10 bg-[#131F22] px-3.5 py-1.5 text-xs text-[#AEC3C3]">
                    {currentQuestion.code_context.focus_hint}
                  </div>
                )}
              </figure>
            )}

            {/* Assessment Focus & Resume Evidence */}
            <div className="space-y-2 pt-1">
              {currentQuestion?.assessment_objective && (
                <p className="text-xs leading-relaxed text-[var(--cl-muted)]">
                  <strong className="mb-0.5 block font-mono text-xs uppercase tracking-wider text-[var(--cl-text)]">
                    Assessment Focus:
                  </strong>
                  {currentQuestion.assessment_objective}
                </p>
              )}

              {currentQuestion?.supporting_resume_evidence && (
                <div className="rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-3 text-xs text-[var(--cl-text-soft)]">
                  <button
                    type="button"
                    onClick={() => setEvidenceExpanded((v) => !v)}
                    aria-expanded={evidenceExpanded}
                    className="flex w-full items-center justify-between text-left"
                  >
                    <span className="flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--cl-accent)]">
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      Grounded In Your Resume
                    </span>
                    <span className="text-[var(--cl-muted)]">
                      {evidenceExpanded ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                  </button>
                  {evidenceExpanded && (
                    <p className="mt-1.5 text-xs leading-snug text-[var(--cl-text)]">
                      {currentQuestion.supporting_resume_evidence}
                    </p>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* 2. Candidate Response Terminal */}
          <section className="space-y-3.5 rounded-3xl border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--cl-text)]">
                  Candidate Response
                </span>

                <div
                  className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                    isCandidateSpeaking
                      ? 'border-[var(--cl-success)]/40 bg-[var(--cl-success-soft)] text-[var(--cl-success)]'
                      : isListening
                      ? 'border-[var(--cl-warning)]/40 bg-[var(--cl-warning-soft)] text-[var(--cl-warning)]'
                      : 'border-[var(--cl-border)] bg-[var(--cl-surface-soft)] text-[var(--cl-muted)]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isCandidateSpeaking
                        ? 'animate-pulse bg-[var(--cl-success)]'
                        : isListening
                        ? 'bg-[var(--cl-warning)]'
                        : 'bg-[var(--cl-faint)]'
                    }`}
                  />
                  <span>
                    {isCandidateSpeaking
                      ? 'Hearing Your Voice (Speaking)'
                      : isListening
                      ? 'Mic Active • Dictate or Type'
                      : responseFormat === 'text'
                      ? 'Typed Answer Mode'
                      : 'Microphone paused'}
                  </span>
                </div>
              </div>

              {/* Dictation Controls */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!consent}
                  title={consent ? 'Dictation' : 'Enable voice in Account > Files & privacy'}
                  onClick={isListening ? stopListening : startListening}
                  className={`flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-medium transition ${
                    isListening
                      ? 'border-[var(--cl-warning)]/45 bg-[var(--cl-warning-soft)] text-[var(--cl-warning)]'
                      : 'border-[var(--cl-border-strong)] bg-[var(--cl-surface-soft)] text-[var(--cl-text)] hover:border-[var(--cl-accent)]'
                  }`}
                >
                  {isListening ? (
                    <>
                      <MicOff className="h-3 w-3" aria-hidden="true" />
                      Pause Mic
                    </>
                  ) : (
                    <>
                      <Mic className="h-3 w-3 text-[var(--cl-success)]" aria-hidden="true" />
                      {consent ? 'Start Mic' : 'Voice off in privacy'}
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleClearAnswer}
                  className="flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs text-[var(--cl-muted)] transition hover:bg-[var(--cl-surface-soft)] hover:text-[var(--cl-text)]"
                  title="Clear Answer"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Clear
                </button>
              </div>
            </div>

            {/* Answer Textarea with Live Streaming Sync */}
            <div className="relative">
              <label htmlFor="candidate-answer-input" className="sr-only">
                Your interview answer
              </label>
              <textarea
                id="candidate-answer-input"
                value={displayedAnswer}
                onChange={(e) => {
                  setEditedQuestion(currentQuestion?.id)
                  setCandidateAnswer(e.target.value)
                }}
                onKeyDown={handleKeyDown}
                placeholder="Speak clearly into your microphone, or type and edit your answer directly here..."
                rows={5}
                className="cl-scrollbar w-full resize-y rounded-2xl border border-[var(--cl-input-border)] bg-[var(--cl-input-bg)] p-4 font-sans text-sm leading-relaxed text-[var(--cl-text)] placeholder:text-[var(--cl-faint)] focus:border-[var(--cl-accent)]"
              />

              {/* Real-time Voice Stream Preview Ribbon */}
              {interimTranscript && isListening && (
                <div className="mt-1 flex items-center gap-2 rounded-xl border border-dashed border-[var(--cl-success)]/45 bg-[var(--cl-success-soft)] px-3.5 py-2 text-xs italic text-[var(--cl-success)]">
                  <span className="h-2 w-2 shrink-0 animate-ping rounded-full bg-[var(--cl-success)]" />
                  <span className="font-mono text-xs font-semibold not-italic">
                    Live Voice Stream:
                  </span>
                  <span className="truncate">&quot;{interimTranscript}&quot;</span>
                </div>
              )}
            </div>

            {/* Submission Error Banner */}
            {submitError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-[var(--cl-danger)]/35 bg-[var(--cl-danger-soft)] p-3 text-xs text-[var(--cl-danger)]"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            {/* Dialogue Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-3 font-mono text-xs text-[var(--cl-muted)]">
                <span className="font-semibold text-[var(--cl-text)]">{wordCount} words</span>
                <span className="text-[var(--cl-border-strong)]">•</span>
                <span className="hidden text-xs text-[var(--cl-muted)] sm:inline-block">
                  STAR Method: Situation, Task, Action, Result
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSubmitAnswer}
                  className="flex items-center gap-2 cv6-btn cv6-btn--dark bg-[var(--cl-accent)] px-6 py-2.5 text-xs font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)] disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Evaluating &amp; Saving...
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      Submit Answer
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>

          {/* Slide-out Technical Scratchpad */}
          {scratchpadOpen && (
            <section className="space-y-2 rounded-3xl border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-4 shadow-[var(--shadow-soft)]">
              <div className="flex items-center justify-between text-xs text-[var(--cl-muted)]">
                <label
                  htmlFor="scratchpad-notes-input"
                  className="font-mono font-semibold uppercase tracking-wider text-[var(--cl-accent)]"
                >
                  Candidate Scratchpad &amp; Code Workspace
                </label>
                <span className="text-xs">Notes are submitted with your answer</span>
              </div>
              <textarea
                id="scratchpad-notes-input"
                value={scratchpadText}
                onChange={(e) => setScratchpadText(e.target.value)}
                placeholder="Write code snippets, architectural trade-offs, or algorithm outlines here..."
                rows={4}
                className="cl-scrollbar w-full rounded-xl border border-[var(--cl-input-border)] bg-[var(--cl-input-bg)] p-3 font-mono text-xs text-[var(--cl-text)] placeholder:text-[var(--cl-faint)] focus:border-[var(--cl-accent)]"
              />
            </section>
          )}
        </div>
      </main>

      {/* 4. Floating Picture-in-Picture Studio Camera Monitor */}
      {(responseFormat !== 'text' || isCameraOn) && (
        <aside
          className={`fixed z-40 transition-all duration-300 ${
            cameraPosition === 'bottom-left' ? 'bottom-5 left-5' : 'bottom-5 right-5'
          } aspect-video w-64 overflow-hidden rounded-2xl border border-[var(--cl-border-strong)] bg-[#0E171A] shadow-2xl sm:w-72 md:w-80`}
          aria-label="Candidate Camera Feed"
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`h-full w-full scale-x-[-1] object-cover transition-opacity duration-300 ${
              isCameraOn ? 'opacity-100' : 'opacity-0'
            }`}
          />

          {!isCameraOn && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0E171A] text-[#AEC3C3]">
              <VideoOff className="mb-1 h-8 w-8 opacity-60" aria-hidden="true" />
              <span className="text-xs font-medium">Camera Feed Paused</span>
            </div>
          )}

          {isCameraOn && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div
                className={`relative h-32 w-28 rounded-2xl border transition-all duration-300 ${
                  faceCount > 1
                    ? 'animate-pulse border-[#FF9CAB] bg-[#FF9CAB]/15'
                    : isFaceAligned && faceCount === 1
                    ? 'border-[#78DFB1]/60'
                    : 'border-white/20'
                }`}
              >
                <span className={`absolute -top-1 -left-1 h-2.5 w-2.5 border-t-2 border-l-2 ${faceCount > 1 ? 'border-[#FF9CAB]' : 'border-[#78DFB1]'}`} />
                <span className={`absolute -top-1 -right-1 h-2.5 w-2.5 border-t-2 border-r-2 ${faceCount > 1 ? 'border-[#FF9CAB]' : 'border-[#78DFB1]'}`} />
                <span className={`absolute -bottom-1 -left-1 h-2.5 w-2.5 border-b-2 border-l-2 ${faceCount > 1 ? 'border-[#FF9CAB]' : 'border-[#78DFB1]'}`} />
                <span className={`absolute -bottom-1 -right-1 h-2.5 w-2.5 border-b-2 border-r-2 ${faceCount > 1 ? 'border-[#FF9CAB]' : 'border-[#78DFB1]'}`} />
              </div>
            </div>
          )}

          <div className="absolute top-2 left-2 flex items-center gap-1.5 rounded-full border border-white/15 bg-[#0E171A]/85 px-2.5 py-0.5 text-xs text-[#EFF6F5] backdrop-blur-md">
            {registeredFace?.snapshotUrl && (
              <img
                src={registeredFace.snapshotUrl}
                alt="Candidate"
                className="h-3.5 w-3.5 rounded-full border border-[#78DFB1] object-cover"
              />
            )}
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                !isCameraOn
                  ? 'bg-[#849D9F]'
                  : faceCount > 1
                  ? 'animate-pulse bg-[#FF9CAB]'
                  : faceCount === 1 && isFaceAligned && !phoneVisible
                  ? 'bg-[#78DFB1]'
                  : 'bg-[#FFD087]'
              }`}
            />
            <span className="font-mono text-xs">
              {!isCameraOn
                ? 'Paused'
                : faceCount > 1
                ? `ALERT: Multiple Faces (${faceCount})`
                : phoneVisible ? 'Phone detected'
                : !hasSample ? 'Checking camera'
                : !isFaceAligned ? 'Face Out of View'
                : vision?.unavailable ? 'Face only'
                : 'Face in view'}
            </span>
          </div>

          {isCameraOn && faceCount < 2 && (detectedObject || vision?.unavailable) && (
            <div role="status" className="absolute top-9 right-2 left-2 rounded-xl bg-[#A32B40] p-1.5 text-center text-xs font-bold text-white">
              {vision?.unavailable ? 'Object checks unavailable' : phoneVisible
                ? 'Mobile phone detected. Please put it away.'
                : `Possible ${detectedObject} in view. Check your workspace.`}
            </div>
          )}

          {isCameraOn && faceCount > 1 && (
            <div className="absolute top-9 right-2 left-2 animate-pulse rounded-xl border border-[#FF9CAB]/50 bg-[#A32B40] p-1.5 text-center text-xs font-bold text-white shadow-lg">
              ⚠️ INTEGRITY ALERT: Multiple Faces Detected in Camera Frame! Ensure only the candidate is present.
            </div>
          )}

          <div className="absolute top-2 right-2 flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                setCameraPosition((p) => (p === 'bottom-right' ? 'bottom-left' : 'bottom-right'))
              }
              aria-label={cameraPosition === 'bottom-right' ? 'Dock Camera Bottom-Left' : 'Dock Camera Bottom-Right'}
              className="rounded-full border border-white/15 bg-[#0E171A]/75 p-1.5 text-[#D3E3E2] transition hover:text-white"
            >
              <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={toggleMic}
              disabled={!consent}
              aria-label={isMicOn ? 'Mute Microphone' : 'Unmute Microphone'}
              className={`rounded-full border p-1.5 transition ${
                isMicOn
                  ? 'border-white/15 bg-[#0E171A]/75 text-white'
                  : 'border-[#FF9CAB] bg-[#A32B40] text-white'
              }`}
            >
              {isMicOn ? <Mic className="h-3 w-3" aria-hidden="true" /> : <MicOff className="h-3 w-3" aria-hidden="true" />}
            </button>

            <button
              type="button"
              onClick={toggleCamera}
              aria-label={isCameraOn ? 'Turn Off Camera' : 'Turn On Camera'}
              className={`rounded-full border p-1.5 transition ${
                isCameraOn
                  ? 'border-white/15 bg-[#0E171A]/75 text-white'
                  : 'border-[#FF9CAB] bg-[#A32B40] text-white'
              }`}
            >
              {isCameraOn ? <Video className="h-3 w-3" aria-hidden="true" /> : <VideoOff className="h-3 w-3" aria-hidden="true" />}
            </button>
          </div>

          <div className="absolute bottom-2 left-2 flex items-center gap-2 rounded-full border border-white/15 bg-[#0E171A]/85 px-2.5 py-0.5 text-xs text-[#EFF6F5] backdrop-blur-md">
            <Mic
              className={`h-3 w-3 shrink-0 ${isCandidateSpeaking ? 'text-[#78DFB1]' : 'text-[#AEC3C3]'}`}
              aria-hidden="true"
            />

            <div className="flex h-2.5 w-12 items-center gap-0.5" aria-hidden="true">
              {[0.2, 0.4, 0.6, 0.8, 1.0, 1.2, 1.4].map((_, i) => {
                const threshold = (i + 1) * 14
                const isActive = audioLevel >= threshold
                return (
                  <span
                    key={i}
                    className={`w-0.5 rounded-sm transition-all duration-75 ${
                      isActive
                        ? i >= 5
                          ? 'h-2.5 bg-[#FF9CAB]'
                          : i >= 3
                          ? 'h-2 bg-[#FFD087]'
                          : 'h-1.5 bg-[#78DFB1]'
                        : 'h-1 bg-white/25'
                    }`}
                  />
                )
              })}
            </div>

            <span className="min-w-[28px] font-mono text-xs text-[#D3E3E2]">
              {audioLevel}%
            </span>
          </div>
        </aside>
      )}

      {/* Integrity Violation Warning Modal */}
      {activeWarning && !isDisqualified && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="proctor-warning-heading"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        >
          <div className="w-full max-w-lg space-y-4 rounded-3xl border border-[var(--cl-warning)]/45 bg-[var(--cl-surface)] p-6 text-[var(--cl-text)] shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[var(--cl-warning)]/40 bg-[var(--cl-warning-soft)] text-[var(--cl-warning)]">
                <AlertTriangle className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <span className="rounded-full border border-[var(--cl-warning)]/40 bg-[var(--cl-warning-soft)] px-2.5 py-0.5 font-mono text-xs font-bold uppercase tracking-wider text-[var(--cl-warning)]">
                  Proctor Warning {activeWarning.count} of 3
                </span>
                <h3
                  id="proctor-warning-heading"
                  className="mt-1 text-base font-bold text-[var(--cl-text)]"
                >
                  Proctored Environment Alert
                </h3>
              </div>
            </div>

            <div className="space-y-1.5 rounded-2xl border border-[var(--cl-warning)]/35 bg-[var(--cl-warning-soft)] p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--cl-warning)]">
                <span>Detected: {activeWarning.type}</span>
                <span className="font-mono text-xs">{activeWarning.timestamp}</span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--cl-text)]">
                {activeWarning.message}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-3 text-xs leading-relaxed text-[var(--cl-muted)]">
              <span className="mb-0.5 block font-mono font-semibold text-[var(--cl-warning)]">
                Rule Reminder:
              </span>
              Stay in this window, keep your face in the guide and put away mobile phones. Exceeding 3 warnings triggers disqualification.
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setActiveWarning(null)}
                className="w-full cv6-btn cv6-btn--dark bg-[var(--cl-accent)] px-5 py-2.5 text-xs font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)] sm:w-auto"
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
          aria-labelledby="fullscreen-lockdown-heading"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
        >
          <div className="w-full max-w-md space-y-4 rounded-3xl border border-[var(--cl-danger)]/50 bg-[var(--cl-surface)] p-6 text-center text-[var(--cl-text)] shadow-2xl">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--cl-danger)]/40 bg-[var(--cl-danger-soft)] text-[var(--cl-danger)]">
              <Lock className="h-7 w-7" aria-hidden="true" />
            </div>

            <div>
              <span className="rounded-full border border-[var(--cl-danger)]/40 bg-[var(--cl-danger-soft)] px-2.5 py-0.5 font-mono text-xs font-bold uppercase tracking-wider text-[var(--cl-danger)]">
                Security Lockdown Required
              </span>
              <h3
                id="fullscreen-lockdown-heading"
                className="mt-1.5 text-lg font-bold tracking-tight text-[var(--cl-text)]"
              >
                Fullscreen Mode Required
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[var(--cl-muted)]">
                Proctored examinations mandate fullscreen mode throughout the test. Exiting fullscreen, minimizing, or shortening the browser window is logged as a security violation.
              </p>
            </div>

            <div className="rounded-xl border border-[var(--cl-danger)]/30 bg-[var(--cl-danger-soft)] p-3 font-mono text-xs text-[var(--cl-danger)]">
              Display Lockdown Enforcement Active
            </div>

            <button
              type="button"
              onClick={handleReenterFullscreen}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--cl-danger)] py-3 text-xs font-semibold text-[var(--cl-bg-dark)] transition hover:opacity-90"
            >
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
              <span>Enter Fullscreen &amp; Resume</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
