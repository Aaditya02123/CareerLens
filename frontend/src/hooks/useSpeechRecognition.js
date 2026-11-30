import { useCallback, useEffect, useRef, useState } from 'react'

export function useSpeechRecognition({ onFinalChunk } = {}) {
  const [isListening, setIsListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [interimTranscript, setInterimTranscript] = useState('')
  const [finalChunk, setFinalChunk] = useState('')
  const [isSupported, setIsSupported] = useState(false)
  const [error, setError] = useState('')

  const recognitionRef = useRef(null)
  const isListeningIntendedRef = useRef(false)
  const onFinalChunkRef = useRef(onFinalChunk)
  const restartTimeoutRef = useRef(null)

  useEffect(() => {
    onFinalChunkRef.current = onFinalChunk
  }, [onFinalChunk])

  useEffect(() => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition

    if (SpeechRecognition) {
      setIsSupported(true)
      const recognition = new SpeechRecognition()
      recognition.continuous = true
      recognition.interimResults = true
      recognition.lang = 'en-US'

      recognition.onstart = () => {
        setIsListening(true)
        setError('')
      }

      recognition.onresult = (event) => {
        let currentInterim = ''
        let currentFinal = ''

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const item = event.results[i]
          if (item.isFinal) {
            currentFinal += item[0].transcript + ' '
          } else {
            currentInterim += item[0].transcript
          }
        }

        if (currentFinal) {
          const trimmedFinal = currentFinal.trim()
          setFinalChunk(trimmedFinal)
          setTranscript((prev) => (prev ? `${prev.trim()} ${trimmedFinal}` : trimmedFinal))
          if (onFinalChunkRef.current) {
            onFinalChunkRef.current(trimmedFinal)
          }
        }
        setInterimTranscript(currentInterim)
      }

      recognition.onerror = (event) => {
        // 'no-speech' is triggered on silence in Chromium; do not treat as fatal error
        if (event.error === 'no-speech') {
          return
        }
        if (event.error === 'aborted') {
          return
        }
        if (event.error === 'not-allowed') {
          isListeningIntendedRef.current = false
          setIsListening(false)
          setError('Microphone permission was denied for speech recognition. Please allow mic permissions.')
          return
        }
        setError(`Speech recognition notice: ${event.error}`)
      }

      recognition.onend = () => {
        setIsListening(false)

        // Critical: Do NOT restart when document is hidden (tab switched / minimized)
        // In Chromium, attempting to start() in background triggers an infinite rapid restart loop
        // that pins the CPU to 100% and freezes the browser tab.
        if (!isListeningIntendedRef.current || (typeof document !== 'undefined' && document.hidden)) {
          return
        }

        // Debounce restart by 300ms to prevent synchronous restart thrashing
        clearTimeout(restartTimeoutRef.current)
        restartTimeoutRef.current = setTimeout(() => {
          if (
            isListeningIntendedRef.current &&
            typeof document !== 'undefined' &&
            !document.hidden &&
            recognitionRef.current
          ) {
            try {
              recognitionRef.current.start()
              setIsListening(true)
            } catch {
              // Already started or busy
            }
          }
        }, 300)
      }

      const handleVisibilityChange = () => {
        if (typeof document === 'undefined') return

        if (document.hidden) {
          // Tab switched away: clear any pending restart timer to prevent background CPU burns
          clearTimeout(restartTimeoutRef.current)
        } else if (isListeningIntendedRef.current) {
          // Tab became visible again: resume listening safely after short delay once tab is active
          clearTimeout(restartTimeoutRef.current)
          restartTimeoutRef.current = setTimeout(() => {
            if (
              isListeningIntendedRef.current &&
              !document.hidden &&
              recognitionRef.current
            ) {
              try {
                recognitionRef.current.start()
                setIsListening(true)
              } catch {
                // Already started or busy
              }
            }
          }, 300)
        }
      }

      document.addEventListener('visibilitychange', handleVisibilityChange)

      recognitionRef.current = recognition

      return () => {
        isListeningIntendedRef.current = false
        clearTimeout(restartTimeoutRef.current)
        document.removeEventListener('visibilitychange', handleVisibilityChange)
        if (recognitionRef.current) {
          try {
            recognitionRef.current.stop()
          } catch {
            // ignore cleanup error
          }
        }
      }
    } else {
      setIsSupported(false)
      setError('Web Speech API is not supported in this browser. You can type your answers directly.')
    }

    return () => {
      isListeningIntendedRef.current = false
      clearTimeout(restartTimeoutRef.current)
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop()
        } catch {
          // ignore cleanup error
        }
      }
    }
  }, [])

  const startListening = useCallback(() => {
    if (!recognitionRef.current) return
    isListeningIntendedRef.current = true
    try {
      setError('')
      recognitionRef.current.start()
      setIsListening(true)
    } catch {
      // Already running
      setIsListening(true)
    }
  }, [])

  const stopListening = useCallback(() => {
    isListeningIntendedRef.current = false
    clearTimeout(restartTimeoutRef.current)
    setIsListening(false)
    if (!recognitionRef.current) return
    try {
      recognitionRef.current.stop()
    } catch {
      // already stopped
    }
    setInterimTranscript('')
  }, [])

  const resetTranscript = useCallback(() => {
    setTranscript('')
    setInterimTranscript('')
    setFinalChunk('')
  }, [])

  return {
    isListening,
    transcript,
    interimTranscript,
    finalChunk,
    isSupported,
    error,
    startListening,
    stopListening,
    resetTranscript,
    setTranscript,
  }
}
