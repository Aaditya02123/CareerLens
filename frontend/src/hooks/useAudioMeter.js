import { useCallback, useEffect, useRef, useState } from 'react'

export function useAudioMeter(mediaStream = null) {
  const [audioLevel, setAudioLevel] = useState(0) // 0 to 100
  const [isSpeaking, setIsSpeaking] = useState(false) // VAD boolean
  const animationFrameRef = useRef(null)
  const audioContextRef = useRef(null)
  const analyserRef = useRef(null)

  const stopMeter = useCallback(() => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current)
      animationFrameRef.current = null
    }
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => {})
      audioContextRef.current = null
    }
    setAudioLevel(0)
    setIsSpeaking(false)
  }, [])

  useEffect(() => {
    const liveAudioTracks = mediaStream
      ? mediaStream.getAudioTracks().filter((track) => track.readyState === 'live')
      : []

    if (!mediaStream || liveAudioTracks.length === 0) {
      stopMeter()
      return
    }

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext
      if (!AudioCtx) return

      const ctx = new AudioCtx()
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {})
      }
      audioContextRef.current = ctx

      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      analyser.smoothingTimeConstant = 0.4
      analyserRef.current = analyser

      const source = ctx.createMediaStreamSource(mediaStream)
      source.connect(analyser)

      const dataArray = new Uint8Array(analyser.frequencyBinCount)
      let lastReportedLevel = 0
      let lastReportedSpeaking = false
      let lastSampleTime = 0

      const sample = (currentTime) => {
        if (!analyserRef.current) return

        // Skip audio sampling when tab is backgrounded to eliminate wasted CPU cycles
        if (typeof document !== 'undefined' && document.hidden) {
          animationFrameRef.current = requestAnimationFrame(sample)
          return
        }

        // Throttle UI state dispatches to at most ~25fps (every 40ms) instead of 60-144fps
        // This slashes React re-render churn by ~75% without perceptible latency
        if (!currentTime || currentTime - lastSampleTime >= 40) {
          lastSampleTime = currentTime || performance.now()

          analyserRef.current.getByteFrequencyData(dataArray)
          let sum = 0
          for (let i = 0; i < dataArray.length; i++) {
            sum += dataArray[i]
          }
          const average = sum / dataArray.length
          // Normalized 0 to 100 with boosted sensitivity so normal speaking shows clearly
          const normalized = Math.min(100, Math.round((average / 70) * 100))
          const speaking = normalized > 10

          // Only trigger React state updates when level changed noticeably (>= 3%) or speaking state toggled
          if (Math.abs(normalized - lastReportedLevel) >= 3 || speaking !== lastReportedSpeaking) {
            lastReportedLevel = normalized
            lastReportedSpeaking = speaking
            setAudioLevel(normalized)
            setIsSpeaking(speaking)
          }
        }

        animationFrameRef.current = requestAnimationFrame(sample)
      }

      animationFrameRef.current = requestAnimationFrame(sample)
    } catch {
      // Audio meter fallback if Web Audio API fails
    }

    return () => {
      stopMeter()
    }
  }, [mediaStream, stopMeter])

  return { audioLevel, isSpeaking, stopMeter }
}
