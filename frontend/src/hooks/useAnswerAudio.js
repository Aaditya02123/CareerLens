import { useEffect, useRef, useState } from 'react'

export function useAnswerAudio(stream, questionId, enabled, listening) {
  const recording = useRef(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    if (!enabled || !questionId || !stream || typeof MediaRecorder === 'undefined') return
    const tracks = stream.getAudioTracks().filter((track) => track.readyState === 'live')
    if (!tracks.length) return
    const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
      .find((type) => MediaRecorder.isTypeSupported(type))
    if (!mimeType) return

    let recorder
    try {
      recorder = new MediaRecorder(new MediaStream(tracks), { mimeType, audioBitsPerSecond: 48000 })
    } catch {
      return
    }

    const chunks = []
    const finished = new Promise((resolve) => {
      recorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data)
      }
      recorder.onstop = () => resolve(chunks.length ? new Blob(chunks, { type: mimeType }) : null)
      recorder.onerror = () => resolve(null)
    })
    recording.current = { recorder, finished, started: false }

    return () => {
      recording.current = null
      if (recorder.state !== 'inactive') recorder.stop()
    }
  }, [enabled, stream, questionId, revision])

  useEffect(() => {
    const current = recording.current
    if (!current) return
    const { recorder } = current
    if (!listening) {
      if (recorder.state === 'recording') recorder.pause()
    } else if (recorder.state === 'paused') {
      recorder.resume()
    } else if (!current.started) {
      try {
        recorder.start()
        current.started = true
      } catch {
        recording.current = null
      }
    }
  }, [listening, enabled, stream, questionId, revision])

  return {
    clear: () => setRevision((value) => value + 1),
    hasAudio: () => Boolean(recording.current?.started),
    finish: () => {
      const current = recording.current
      if (!current?.started) return null
      if (current.recorder.state !== 'inactive') current.recorder.stop()
      return current.finished
    },
  }
}
