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
  const canProceed = hasCamera && hasMic && isNormsCompliant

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
    <div className="mx-auto max-w-5xl space-y-5 px-1 sm:px-2 animate-fade-in text-slate-100">
      {/* Studio Header Console */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#0d1220]/95 p-6 shadow-xl backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
                <Radio className="h-3.5 w-3.5" />
              </span>
              <p className="text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-indigo-400">
                Pre-Flight Hardware & Verification Check
              </p>
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white">
              System & Environment Setup
            </h1>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              Verify video, audio, and network connectivity, and register your face identity before entering the AI Interview Room.
            </p>
          </div>

          {session?.id && (
            <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/80 px-3.5 py-1.5 font-mono text-xs text-slate-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span>Session #{session.id}</span>
            </div>
          )}
        </div>
      </div>

      {mediaError && (
        <div className="flex items-start gap-3 rounded-2xl border border-red-500/30 bg-red-950/20 p-4 text-xs text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <p>{mediaError}</p>
        </div>
      )}

      {/* Main Studio Setup Grid */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
        {/* Left Column: Video Mirror & Biometric Reticle (7 cols) */}
        <div className="space-y-4 md:col-span-7">
          <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-slate-800 bg-black shadow-2xl">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover scale-x-[-1]"
            />

            {/* Technical Reticle Guide */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div
                className={`h-48 w-40 rounded-[45%] border-2 transition-all duration-300 flex items-center justify-center ${
                  faceCount > 1
                    ? 'border-red-500 bg-red-500/10 shadow-[0_0_20px_rgba(239,68,68,0.4)] animate-pulse'
                    : isFaceAligned && faceCount === 1
                    ? 'border-emerald-400 border-solid bg-emerald-500/5 shadow-[0_0_15px_rgba(52,211,153,0.3)]'
                    : 'border-2 border-dashed border-amber-400/60'
                }`}
              >
                {faceCount > 1 && (
                  <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-[9px] font-mono font-bold uppercase tracking-wider text-white shadow-lg">
                    Multiple Faces ({faceCount})
                  </span>
                )}
              </div>
            </div>

            {/* Top-Left: Face Framing Detection Pill */}
            <div className="absolute top-3 left-3 flex items-center gap-2 rounded-full bg-black/80 px-3 py-1 text-[11px] backdrop-blur-md border border-white/10 shadow-lg">
              <span
                className={`h-2 w-2 rounded-full ${
                  faceCount > 1
                    ? 'bg-red-500 animate-pulse'
                    : faceCount === 1
                    ? 'bg-emerald-400'
                    : 'bg-amber-400'
                }`}
              />
              <span
                className={`font-mono text-[10px] ${
                  faceCount > 1
                    ? 'text-red-400 font-bold'
                    : faceCount === 1
                    ? 'text-emerald-300'
                    : 'text-amber-300'
                }`}
              >
                {faceCount > 1
                  ? `Multiple Faces (${faceCount})`
                  : faceCount === 1
                  ? (isFaceAligned ? '1 Face Aligned' : '1 Face Detected')
                  : 'Face Not Detected'}
              </span>
            </div>

            {/* Live Audio Indicator Badge */}
            <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-black/80 px-3 py-1 text-xs backdrop-blur-md border border-white/10 shadow-lg">
              <Mic className={`h-3.5 w-3.5 ${isSpeaking ? 'text-emerald-400' : 'text-slate-400'}`} />
              <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-400 transition-all duration-75"
                  style={{ width: `${Math.min(100, audioLevel * 1.5)}%` }}
                />
              </div>
              <span className="text-[10px] text-slate-300 font-mono">
                {audioLevel}%
              </span>
            </div>

            {/* Camera Status */}
            <div className="absolute top-3 right-3 rounded-full bg-black/75 px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-300 backdrop-blur-md border border-white/10">
              {hasCamera ? (
                <span className="flex items-center gap-1.5 text-emerald-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Camera Active
                </span>
              ) : (
                'Camera Inactive'
              )}
            </div>
          </div>

          {/* Biometric Face Registration Card */}
          <div className="rounded-2xl border border-slate-800/90 bg-[#0d1220]/95 p-4 shadow-xl backdrop-blur-xl space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ScanFace className="h-4 w-4 text-indigo-400" />
                <span className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-200">
                  Candidate Face Registration
                </span>
              </div>
              {isRegistered ? (
                <span className="flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-950/20 px-2.5 py-0.5 text-[10px] font-mono font-semibold text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" />
                  Registered
                </span>
              ) : (
                <span className="rounded-full border border-amber-500/30 bg-amber-950/20 px-2.5 py-0.5 text-[10px] font-mono font-semibold text-amber-400">
                  Registration Required
                </span>
              )}
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              {faceStatusMessage}
            </p>

            <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-800/60">
              {isRegistered ? (
                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-3">
                    {registeredProfile?.snapshotUrl ? (
                      <img
                        src={registeredProfile.snapshotUrl}
                        alt="Registered Candidate Face"
                        className="h-11 w-11 rounded-xl object-cover border border-emerald-500/40 shadow-md"
                      />
                    ) : (
                      <div className="h-11 w-11 rounded-xl bg-emerald-950/40 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                        <CheckCircle2 className="h-5 w-5" />
                      </div>
                    )}
                    <div>
                      <span className="text-xs font-semibold text-white block">
                        Identity Verified & Locked
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        {registeredProfile?.timestamp
                          ? `Timestamp: ${new Date(registeredProfile.timestamp).toLocaleTimeString()}`
                          : 'Identity Verified'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={resetRegistration}
                    className="flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-white transition"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Re-verify
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between w-full">
                  <span className="text-[11px] text-slate-400">
                    Center face with zero secondary persons in view.
                  </span>
                  <button
                    type="button"
                    disabled={faceCount !== 1}
                    onClick={registerFace}
                    className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold shadow-md transition ${
                      faceCount === 1
                        ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                        : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700/40'
                    }`}
                  >
                    <ScanFace className="h-3.5 w-3.5" />
                    <span>Register & Verify Face</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Hardware Diagnostics & Experience Mode (5 cols) */}
        <div className="space-y-4 md:col-span-5">
          {/* Hardware Diagnostic Checklist */}
          <div className="rounded-2xl border border-slate-800/90 bg-[#0d1220]/95 p-5 shadow-xl backdrop-blur-xl space-y-2.5">
            <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300">
              Hardware & Integrity Status
            </h3>

            {/* Camera */}
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="flex items-center gap-2.5">
                <Camera className="h-4 w-4 text-slate-400" />
                <span className="text-xs font-medium text-slate-200">Camera</span>
              </div>
              {hasCamera ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <span className="text-[10px] font-mono text-amber-400">Checking...</span>
              )}
            </div>

            {/* Mic */}
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="flex items-center gap-2.5">
                <Mic className="h-4 w-4 text-slate-400" />
                <span className="text-xs font-medium text-slate-200">Microphone</span>
              </div>
              {hasMic ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <span className="text-[10px] font-mono text-amber-400">Checking...</span>
              )}
            </div>

            {/* Face Identity & Interview Norms */}
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="flex items-center gap-2.5">
                <ScanFace className="h-4 w-4 text-slate-400" />
                <span className="text-xs font-medium text-slate-200">Face Identity & Norms</span>
              </div>
              {isRegistered && faceCount === 1 ? (
                <div className="flex items-center gap-1 text-[10px] font-mono font-semibold text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  <span>1 Face Verified</span>
                </div>
              ) : faceCount > 1 ? (
                <div className="flex items-center gap-1 text-[10px] font-mono font-semibold text-red-400">
                  <AlertCircle className="h-3.5 w-3.5 text-red-400" />
                  <span>Multiple Faces ({faceCount})</span>
                </div>
              ) : !isRegistered ? (
                <span className="text-[10px] font-mono text-amber-400">Registration Required</span>
              ) : (
                <span className="text-[10px] font-mono text-amber-400">Face Out of View</span>
              )}
            </div>

            {/* Speaker Output */}
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="flex items-center gap-2.5">
                <Volume2 className="h-4 w-4 text-slate-400" />
                <span className="text-xs font-medium text-slate-200">Speaker Output</span>
              </div>
              <button
                type="button"
                onClick={handlePlaySpeakerTest}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-mono text-slate-200 hover:bg-slate-700 transition"
              >
                {audioPlayed ? 'Test Again' : 'Play Chime'}
              </button>
            </div>

            {/* Network Latency */}
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="flex items-center gap-2.5">
                <Wifi className="h-4 w-4 text-slate-400" />
                <span className="text-xs font-medium text-slate-200">Network Ping</span>
              </div>
              <span className="text-xs font-mono text-slate-400">
                {networkLoading ? 'Pinging...' : `${networkLatency} ms`}
              </span>
            </div>
          </div>

          {/* Mode Selector */}
          <div className="rounded-2xl border border-slate-800/90 bg-[#0d1220]/95 p-5 shadow-xl backdrop-blur-xl space-y-3">
            <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300">
              Select Experience Mode
            </h3>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setInterviewMode('practice')}
                className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                  interviewMode === 'practice'
                    ? 'border-indigo-500 bg-indigo-950/30 text-white shadow-md'
                    : 'border-slate-800 bg-slate-900/50 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5 font-medium text-xs">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                  Practice Mode
                </div>
                <p className="mt-1 text-[10px] leading-4 text-slate-400">
                  Coaching, instant exemplar answers, and roadmap skill sync.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setInterviewMode('proctored')}
                className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                  interviewMode === 'proctored'
                    ? 'border-red-500/80 bg-red-950/25 text-white shadow-md'
                    : 'border-slate-800 bg-slate-900/50 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5 font-medium text-xs">
                  <Shield className="h-3.5 w-3.5 text-red-400" />
                  Proctored Mode
                </div>
                <p className="mt-1 text-[10px] leading-4 text-slate-400">
                  Fullscreen lockdown, tab switch interception & 3-warning audit.
                </p>
              </button>
            </div>
          </div>

          {/* Action Launch Bar */}
          <div className="space-y-2 pt-1">
            {!canProceed && (
              <p className="text-[11px] text-amber-400 text-center px-1">
                {!hasCamera || !hasMic
                  ? 'Camera and microphone must be active to proceed.'
                  : faceCount > 1
                  ? '⚠️ Multiple faces detected. Ensure only the candidate is present.'
                  : !isRegistered
                  ? '📸 Please register your face identity above to meet interview norms.'
                  : 'Please position your face inside the camera guide to start.'}
              </p>
            )}

            <div className="flex items-center gap-3">
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="flex-1 rounded-xl border border-slate-800 bg-slate-900/60 py-3 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-white transition"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                disabled={!canProceed}
                onClick={handleStartInterview}
                className={`flex items-center justify-center gap-2 rounded-xl py-3 text-xs font-semibold shadow-xl transition ${
                  canProceed
                    ? 'flex-1 bg-indigo-600 text-white hover:bg-indigo-500'
                    : 'flex-1 bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700/40'
                }`}
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Enter AI Interview Room</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
