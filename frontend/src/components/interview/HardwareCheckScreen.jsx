import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Camera,
  CheckCircle2,
  Mic,
  Volume2,
  Wifi,
  Shield,
  Radio,
  AlertCircle,
  Play,
  ScanFace,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import { useAudioMeter } from '../../hooks/useAudioMeter'
import { useFaceDetection } from '../../hooks/useFaceDetection'
import { checkNetworkLatency } from '../../services/api/interviewProctoring'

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

export default function HardwareCheckScreen({
  session,
  preparing = false,
  onProceed,
  onCancel,
}) {
  const videoRef = useRef(null)
  const proceedingRef = useRef(false)
  const [stream, setStream] = useState(null)
  const [hasCamera, setHasCamera] = useState(false)
  const [hasMic, setHasMic] = useState(false)
  const [mediaError, setMediaError] = useState('')
  const [audioPlayed, setAudioPlayed] = useState(false)
  const [networkLatency, setNetworkLatency] = useState(null)
  const [networkLoading, setNetworkLoading] = useState(true)
  const [interviewMode, setInterviewMode] = useState('practice') // 'practice' | 'proctored'

  const { audioLevel, isSpeaking } = useAudioMeter(stream)

  const {
    faceCount,
    isFaceAligned,
    isRegistered,
    registeredProfile,
    statusMessage: faceStatusMessage,
    registerFace,
    resetRegistration,
  } = useFaceDetection({
    videoRef,
    isEnabled: hasCamera,
    intervalMs: 500,
  })

  // Start media devices on mount
  useEffect(() => {
    let activeStream = null
    let isCancelled = false

    async function initMedia() {
      try {
        setMediaError('')
        if (!navigator?.mediaDevices?.getUserMedia) {
          throw new Error('Webcam & audio media access is not supported by your browser.')
        }

        const userMedia = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            facingMode: 'user',
          },
          audio: true,
        })

        if (isCancelled) {
          userMedia.getTracks().forEach((track) => track.stop())
          return
        }

        activeStream = userMedia
        setStream(userMedia)
        setHasCamera(userMedia.getVideoTracks().some((track) => track.readyState === 'live'))
        setHasMic(userMedia.getAudioTracks().some((track) => track.readyState === 'live'))

        if (videoRef.current) {
          videoRef.current.srcObject = userMedia
          videoRef.current.play().catch(() => {})
        }
      } catch (err) {
        if (isCancelled) return
        setMediaError(
          err.name === 'NotAllowedError'
            ? 'Camera and microphone access was denied. Please allow camera & microphone permissions in your browser bar.'
            : `Hardware access notice: ${err.message}`
        )
      }
    }

    void initMedia()

    void checkNetworkLatency().then((res) => {
      setNetworkLatency(res.latencyMs)
      setNetworkLoading(false)
    })

    return () => {
      isCancelled = true
      if (activeStream && !proceedingRef.current) {
        activeStream.getTracks().forEach((track) => track.stop())
      }
    }
  }, [])

  // Speaker audio test chime
  const handlePlaySpeakerTest = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext
      if (!AudioCtx) {
        setAudioPlayed(true)
        return
      }
      const ctx = new AudioCtx()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()

      osc.type = 'sine'
      osc.frequency.setValueAtTime(523.25, ctx.currentTime) // C5
      osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.15) // E5
      osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.3) // G5

      gain.gain.setValueAtTime(0.15, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.45)

      osc.connect(gain)
      gain.connect(ctx.destination)

      osc.start()
      osc.stop(ctx.currentTime + 0.45)
      setAudioPlayed(true)
    } catch {
      setAudioPlayed(true)
    }
  }, [])

  const isNormsCompliant = isRegistered && faceCount === 1
  const canProceed = !preparing && hasCamera && hasMic && isNormsCompliant

  const handleStartInterview = async () => {
    if (!canProceed) return
    proceedingRef.current = true
    // Request fullscreen on candidate's direct user gesture
    await requestAppFullscreen()
    onProceed({
      mode: interviewMode,
      stream,
      registeredFace: registeredProfile,
    })
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-1 sm:px-2 text-[var(--cl-text)]">
      {/* Hardware Pre-Check Header */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-[var(--cl-accent)]/30 bg-[var(--cl-accent-soft)] text-[var(--cl-accent)]">
                <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--cl-accent)]">
                Pre-Flight Hardware &amp; Verification Check
              </p>
            </div>
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--cl-text)]">
              System &amp; Environment Setup
            </h1>
            <p className="mt-1 text-sm text-[var(--cl-muted)]">
              Verify camera, audio, and network readiness—or switch to typed practice at any time.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {interviewMode === 'practice' && (
              <button
                type="button"
                disabled={preparing}
                onClick={() => {
                  onProceed({
                    mode: 'practice',
                    stream: null,
                    registeredFace: null,
                  })
                }}
                className="rounded-[var(--radius-md)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
              >
                Continue by typing
              </button>
            )}
            {session?.id && (
              <div className="flex items-center gap-2 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-3 py-1.5 font-mono text-xs text-[var(--cl-text)]">
                <span className="h-2 w-2 rounded-full bg-[var(--cl-success)]" aria-hidden="true" />
                <span>Session #{session.id}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {mediaError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--cl-danger)]/35 bg-[var(--cl-danger-soft)] p-4 text-sm text-[var(--cl-danger)]"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{mediaError}</p>
          </div>
          {interviewMode === 'practice' && (
            <button
              type="button"
              disabled={preparing}
              onClick={() => {
                onProceed({
                  mode: 'practice',
                  stream: null,
                  registeredFace: null,
                })
              }}
              className="cv6-btn cv6-btn--dark bg-[var(--cl-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)]"
            >
              Continue by typing
            </button>
          )}
        </div>
      )}

      {/* Main Studio Setup Grid */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
        {/* Left Column: Video Mirror & Face Verification (7 cols) */}
        <div className="space-y-4 md:col-span-7">
          <div className="relative aspect-video w-full overflow-hidden rounded-[var(--radius-lg)] border border-[var(--cl-border-strong)] bg-[#0E171A] shadow-[var(--shadow-soft)]">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full scale-x-[-1] object-cover"
            />

            {/* Framing Guide Reticle */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div
                className={`flex h-48 w-40 items-center justify-center rounded-[45%] border-2 transition-all duration-300 ${
                  faceCount > 1
                    ? 'animate-pulse border-[var(--cl-danger)] bg-[var(--cl-danger-soft)]'
                    : isFaceAligned && faceCount === 1
                    ? 'border-[var(--cl-success)] bg-[var(--cl-success)]/10'
                    : 'border-dashed border-[var(--cl-warning)]/70'
                }`}
              >
                {faceCount > 1 && (
                  <span className="rounded-full bg-[var(--cl-danger)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--cl-bg-dark)] shadow">
                    Multiple Faces ({faceCount})
                  </span>
                )}
              </div>
            </div>

            {/* Top-Left: Face Framing Detection Pill */}
            <div className="absolute top-3 left-3 flex items-center gap-2 rounded-full border border-white/15 bg-[#0E171A]/85 px-3 py-1 text-xs text-[#EFF6F5] backdrop-blur-md">
              <span
                className={`h-2 w-2 rounded-full ${
                  faceCount > 1
                    ? 'animate-pulse bg-[#FF9CAB]'
                    : faceCount === 1
                    ? 'bg-[#78DFB1]'
                    : 'bg-[#FFD087]'
                }`}
              />
              <span className="font-mono text-xs">
                {faceCount > 1
                  ? `Multiple Faces (${faceCount})`
                  : faceCount === 1
                  ? (isFaceAligned ? '1 Face Aligned' : '1 Face Detected')
                  : 'Face Not Detected'}
              </span>
            </div>

            {/* Bottom-Left: Live Audio Indicator with native <progress> */}
            <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-full border border-white/15 bg-[#0E171A]/85 px-3 py-1 text-xs text-[#EFF6F5] backdrop-blur-md">
              <Mic
                className={`h-3.5 w-3.5 ${isSpeaking ? 'text-[#78DFB1]' : 'text-[#AEC3C3]'}`}
                aria-hidden="true"
              />
              <progress
                className="cl-progress w-16"
                max={100}
                value={Math.min(100, audioLevel * 1.5)}
                aria-label="Microphone volume meter"
              />
              <span className="font-mono text-xs text-[#D3E3E2]">
                {audioLevel}%
              </span>
            </div>

            {/* Top-Right: Camera Status */}
            <div className="absolute top-3 right-3 rounded-full border border-white/15 bg-[#0E171A]/85 px-3 py-1 font-mono text-xs text-[#EFF6F5] backdrop-blur-md">
              {hasCamera ? (
                <span className="flex items-center gap-1.5 text-[#78DFB1]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#78DFB1]" />
                  Camera Active
                </span>
              ) : (
                'Camera Inactive'
              )}
            </div>
          </div>

          {/* Face Registration Card */}
          <div className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ScanFace className="h-4 w-4 text-[var(--cl-accent)]" aria-hidden="true" />
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--cl-text)]">
                  Candidate Face Registration
                </span>
              </div>
              {isRegistered ? (
                <span className="flex items-center gap-1 rounded-full border border-[var(--cl-success)]/35 bg-[var(--cl-success-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--cl-success)]">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  Registered
                </span>
              ) : (
                <span className="rounded-full border border-[var(--cl-warning)]/35 bg-[var(--cl-warning-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--cl-warning)]">
                  Registration Required
                </span>
              )}
            </div>

            <p className="text-xs leading-relaxed text-[var(--cl-muted)]">
              {faceStatusMessage}
            </p>

            <div className="flex items-center justify-between gap-3 border-t border-[var(--cl-border)] pt-3">
              {isRegistered ? (
                <div className="flex w-full items-center justify-between">
                  <div className="flex items-center gap-3">
                    {registeredProfile?.snapshotUrl ? (
                      <img
                        src={registeredProfile.snapshotUrl}
                        alt="Registered Candidate Face"
                        className="h-11 w-11 rounded-xl border border-[var(--cl-success)]/40 object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--cl-success)]/35 bg-[var(--cl-success-soft)] text-[var(--cl-success)]">
                        <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                      </div>
                    )}
                    <div>
                      <span className="block text-xs font-semibold text-[var(--cl-text)]">
                        Identity Verified &amp; Locked
                      </span>
                      <span className="font-mono text-xs text-[var(--cl-muted)]">
                        {registeredProfile?.timestamp
                          ? `Timestamp: ${new Date(registeredProfile.timestamp).toLocaleTimeString()}`
                          : 'Identity Verified'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={resetRegistration}
                    className="flex items-center gap-1 text-xs font-medium text-[var(--cl-muted)] transition hover:text-[var(--cl-text)]"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    Re-verify
                  </button>
                </div>
              ) : (
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[var(--cl-muted)]">
                    Center face with zero secondary persons in view.
                  </span>
                  <button
                    type="button"
                    disabled={faceCount !== 1}
                    onClick={registerFace}
                    className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                      faceCount === 1
                        ? 'bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)] hover:bg-[var(--cl-accent-hover)]'
                        : 'cursor-not-allowed border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] text-[var(--cl-faint)]'
                    }`}
                  >
                    <ScanFace className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Register &amp; Verify Face</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Diagnostics & Mode Selector (5 cols) */}
        <div className="space-y-4 md:col-span-5">
          <div className="space-y-2.5 rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 shadow-xs">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--cl-text)]">
              Hardware &amp; Integrity Status
            </h2>

            <div className="flex items-center justify-between rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-3">
              <div className="flex items-center gap-2.5">
                <Camera className="h-4 w-4 text-[var(--cl-muted)]" aria-hidden="true" />
                <span className="text-xs font-medium text-[var(--cl-text)]">Camera</span>
              </div>
              {hasCamera ? (
                <CheckCircle2 className="h-4 w-4 text-[var(--cl-success)]" aria-label="Camera ready" />
              ) : (
                <span className="font-mono text-xs text-[var(--cl-warning)]">Checking...</span>
              )}
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-3">
              <div className="flex items-center gap-2.5">
                <Mic className="h-4 w-4 text-[var(--cl-muted)]" aria-hidden="true" />
                <span className="text-xs font-medium text-[var(--cl-text)]">Microphone</span>
              </div>
              {hasMic ? (
                <CheckCircle2 className="h-4 w-4 text-[var(--cl-success)]" aria-label="Microphone ready" />
              ) : (
                <span className="font-mono text-xs text-[var(--cl-warning)]">Checking...</span>
              )}
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-3">
              <div className="flex items-center gap-2.5">
                <ScanFace className="h-4 w-4 text-[var(--cl-muted)]" aria-hidden="true" />
                <span className="text-xs font-medium text-[var(--cl-text)]">Face Identity &amp; Norms</span>
              </div>
              {isRegistered && faceCount === 1 ? (
                <div className="flex items-center gap-1 font-mono text-xs font-semibold text-[var(--cl-success)]">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>1 Face Verified</span>
                </div>
              ) : faceCount > 1 ? (
                <div className="flex items-center gap-1 font-mono text-xs font-semibold text-[var(--cl-danger)]">
                  <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Multiple Faces ({faceCount})</span>
                </div>
              ) : !isRegistered ? (
                <span className="font-mono text-xs text-[var(--cl-warning)]">Registration Required</span>
              ) : (
                <span className="font-mono text-xs text-[var(--cl-warning)]">Face Out of View</span>
              )}
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-3">
              <div className="flex items-center gap-2.5">
                <Volume2 className="h-4 w-4 text-[var(--cl-muted)]" aria-hidden="true" />
                <span className="text-xs font-medium text-[var(--cl-text)]">Speaker Output</span>
              </div>
              <button
                type="button"
                onClick={handlePlaySpeakerTest}
                className="rounded-lg border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] px-2.5 py-1 text-xs font-medium text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
              >
                {audioPlayed ? 'Test Again' : 'Play Chime'}
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-3">
              <div className="flex items-center gap-2.5">
                <Wifi className="h-4 w-4 text-[var(--cl-muted)]" aria-hidden="true" />
                <span className="text-xs font-medium text-[var(--cl-text)]">Network Ping</span>
              </div>
              <span className="font-mono text-xs text-[var(--cl-text-soft)]">
                {networkLoading ? 'Pinging...' : `${networkLatency} ms`}
              </span>
            </div>
          </div>

          <div className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 shadow-xs">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--cl-text)]">
              Select Experience Mode
            </h2>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setInterviewMode('practice')}
                aria-pressed={interviewMode === 'practice'}
                className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                  interviewMode === 'practice'
                    ? 'border-[var(--cl-accent)] bg-[var(--cl-accent-soft)] text-[var(--cl-text)]'
                    : 'border-[var(--cl-border)] bg-[var(--cl-surface-soft)] text-[var(--cl-muted)] hover:border-[var(--cl-border-strong)]'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--cl-text)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--cl-accent)]" aria-hidden="true" />
                  Practice Mode
                </div>
                <p className="mt-1 text-xs leading-4 text-[var(--cl-muted)]">
                  Coaching, exemplar answers, and roadmap skill sync.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setInterviewMode('proctored')}
                aria-pressed={interviewMode === 'proctored'}
                className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                  interviewMode === 'proctored'
                    ? 'border-[var(--cl-danger)] bg-[var(--cl-danger-soft)] text-[var(--cl-text)]'
                    : 'border-[var(--cl-border)] bg-[var(--cl-surface-soft)] text-[var(--cl-muted)] hover:border-[var(--cl-border-strong)]'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--cl-text)]">
                  <Shield className="h-3.5 w-3.5 text-[var(--cl-danger)]" aria-hidden="true" />
                  Proctored Mode
                </div>
                <p className="mt-1 text-xs leading-4 text-[var(--cl-muted)]">
                  Fullscreen lockdown, tab switch guard &amp; 3-warning audit.
                </p>
              </button>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            {!preparing && !canProceed && (
              <p className="px-1 text-center text-xs text-[var(--cl-warning)]">
                {!hasCamera || !hasMic
                  ? 'Camera and microphone must be active to proceed.'
                  : faceCount > 1
                  ? 'Multiple faces detected. Ensure only the candidate is present.'
                  : !isRegistered
                  ? 'Please register your face identity above to meet interview norms.'
                  : 'Please position your face inside the camera guide to start.'}
              </p>
            )}

            <div className="flex items-center gap-3">
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="flex-1 rounded-xl border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] py-3 text-xs font-semibold text-[var(--cl-text)] transition hover:bg-[var(--cl-surface-soft)]"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                disabled={!canProceed}
                onClick={handleStartInterview}
                className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-xs font-semibold transition ${
                  canProceed
                    ? 'bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)] hover:bg-[var(--cl-accent-hover)]'
                    : 'cursor-not-allowed border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] text-[var(--cl-faint)]'
                }`}
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>{preparing ? 'Preparing interview questions…' : 'Enter AI Interview Room'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
