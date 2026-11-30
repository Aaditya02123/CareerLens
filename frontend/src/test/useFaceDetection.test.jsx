// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFaceDetection } from '../hooks/useFaceDetection'

class MockFaceDetector {
  static detectMock = vi.fn()

  constructor(options) {
    this.options = options
  }

  detect(videoEl) {
    return MockFaceDetector.detectMock(videoEl)
  }
}

describe('useFaceDetection hook', () => {
  let mockVideoEl

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()

    mockVideoEl = {
      videoWidth: 640,
      videoHeight: 360,
      readyState: 4,
    }
    window.FaceDetector = MockFaceDetector
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    delete window.FaceDetector
  })

  it('initializes with default safe state', () => {
    const videoRef = { current: mockVideoEl }
    const { result } = renderHook(() =>
      useFaceDetection({ videoRef, isEnabled: false })
    )

    expect(result.current.faceCount).toBe(0)
    expect(result.current.isFaceAligned).toBe(false)
    expect(result.current.isRegistered).toBe(false)
    expect(result.current.registeredProfile).toBeNull()
    expect(result.current.faceBoxes).toEqual([])
  })

  it('successfully registers candidate face profile', () => {
    const videoRef = { current: mockVideoEl }
    const { result } = renderHook(() =>
      useFaceDetection({ videoRef, isEnabled: false })
    )

    act(() => {
      const profile = result.current.registerFace()
      expect(profile).toBeDefined()
      expect(profile.verified).toBe(true)
    })

    expect(result.current.isRegistered).toBe(true)
    expect(result.current.registeredProfile).toBeDefined()
    expect(result.current.registeredProfile.verified).toBe(true)

    // Reset registration
    act(() => {
      result.current.resetRegistration()
    })
    expect(result.current.isRegistered).toBe(false)
    expect(result.current.registeredProfile).toBeNull()
  })

  it('detects single aligned face with native FaceDetector', async () => {
    MockFaceDetector.detectMock.mockResolvedValue([
      {
        boundingBox: { x: 180, y: 50, width: 280, height: 260 },
      },
    ])

    const videoRef = { current: mockVideoEl }
    const { result } = renderHook(() =>
      useFaceDetection({ videoRef, isEnabled: true, intervalMs: 500 })
    )

    // Advance timer to trigger detection tick
    await act(async () => {
      vi.advanceTimersByTime(550)
      await Promise.resolve()
    })

    expect(MockFaceDetector.detectMock).toHaveBeenCalled()
    expect(result.current.faceCount).toBe(1)
    expect(result.current.isFaceAligned).toBe(true)
    expect(result.current.statusMessage).toMatch(/Optimal face framing/i)
  })

  it('enforces temporal persistence for multi-face detection (requires 2 consecutive frames)', async () => {
    const onMultipleFaces = vi.fn()
    MockFaceDetector.detectMock.mockResolvedValue([
      { boundingBox: { x: 100, y: 50, width: 200, height: 200 } },
      { boundingBox: { x: 380, y: 50, width: 200, height: 200 } },
    ])

    const videoRef = { current: mockVideoEl }
    const { result } = renderHook(() =>
      useFaceDetection({
        videoRef,
        isEnabled: true,
        intervalMs: 500,
        onMultipleFacesDetected: onMultipleFaces,
      })
    )

    // Frame 1: Multi-face detected, but temporal filter suppresses single-frame flicker
    await act(async () => {
      vi.advanceTimersByTime(550)
      await Promise.resolve()
    })

    expect(result.current.faceCount).toBe(1)
    expect(onMultipleFaces).not.toHaveBeenCalled()

    // Frame 2: Sustained multi-face presence -> fires integrity alert
    await act(async () => {
      vi.advanceTimersByTime(550)
      await Promise.resolve()
    })

    expect(result.current.faceCount).toBe(2)
    expect(onMultipleFaces).toHaveBeenCalledWith(2, expect.any(Array))
    expect(result.current.statusMessage).toMatch(/Multiple faces detected/i)
  })
})
