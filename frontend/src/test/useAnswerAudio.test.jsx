// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useAnswerAudio } from '../hooks/useAnswerAudio'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('pauses on mute, retains a retry and isolates each question', async () => {
  const stream = { getAudioTracks: () => [{ readyState: 'live' }] }
  let recorder
  vi.stubGlobal('MediaStream', class {})
  vi.stubGlobal('MediaRecorder', class {
    static isTypeSupported(type) { return type === 'audio/mp4' }
    constructor() { recorder = this }
    start() { this.state = 'recording' }
    pause() { this.state = 'paused' }
    resume() { this.state = 'recording' }
    stop() {
      this.state = 'inactive'
      this.ondataavailable({ data: new Blob(['voice']) })
      this.onstop()
    }
  })
  const { result, rerender } = renderHook(
    ([id, enabled, listening]) => useAnswerAudio(stream, id, enabled, listening),
    { initialProps: [1, true, true] }
  )
  expect(recorder.state).toBe('recording')
  rerender([1, true, false])
  expect(recorder.state).toBe('paused')
  rerender([1, true, true])
  expect(recorder.state).toBe('recording')
  const blob = await result.current.finish()
  expect(blob.type).toBe('audio/mp4')
  expect(await result.current.finish()).toBe(blob)
  rerender([2, true, false])
  expect(result.current.hasAudio()).toBe(false)
  rerender([2, false, true])
  expect(result.current.finish()).toBeNull()
})
