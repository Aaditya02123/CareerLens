// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import HardwareCheckScreen from '../components/interview/HardwareCheckScreen'

vi.mock('../services/api/interviewProctoring', () => ({
  checkNetworkLatency: vi.fn().mockResolvedValue({ success: true, latencyMs: 24 }),
}))

vi.mock('../hooks/useAudioMeter', () => ({
  useAudioMeter: () => ({
    audioLevel: 30,
    isSpeaking: true,
  }),
}))

let faceDetectionMock = {
  faceCount: 1,
  isFaceAligned: true,
  isRegistered: false,
  registeredProfile: null,
  statusMessage: 'Optimal face framing detected. Look directly at the camera.',
  registerFace: vi.fn(),
  resetRegistration: vi.fn(),
}

vi.mock('../hooks/useFaceDetection', () => ({
  useFaceDetection: () => faceDetectionMock,
}))

describe('HardwareCheckScreen', () => {
  let mockStream
  let mockVideoTrack
  let mockAudioTrack

  beforeEach(() => {
    vi.clearAllMocks()
    window.HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue()

    mockVideoTrack = { kind: 'video', readyState: 'live', stop: vi.fn() }
    mockAudioTrack = { kind: 'audio', readyState: 'live', stop: vi.fn() }
    mockStream = {
      getVideoTracks: vi.fn().mockReturnValue([mockVideoTrack]),
      getAudioTracks: vi.fn().mockReturnValue([mockAudioTrack]),
      getTracks: vi.fn().mockReturnValue([mockVideoTrack, mockAudioTrack]),
    }

    navigator.mediaDevices = {
      getUserMedia: vi.fn().mockResolvedValue(mockStream),
    }

    faceDetectionMock = {
      faceCount: 1,
      isFaceAligned: true,
      isRegistered: false,
      registeredProfile: null,
      statusMessage: 'Optimal face framing detected. Look directly at the camera.',
      registerFace: vi.fn(() => {
        faceDetectionMock.isRegistered = true
        faceDetectionMock.registeredProfile = { verified: true, timestamp: new Date().toISOString() }
      }),
      resetRegistration: vi.fn(),
    }
  })

  afterEach(() => {
    cleanup()
  })

  it('runs device setup while questions are being prepared and gates entry', async () => {
    const { rerender } = render(<HardwareCheckScreen preparing />)
    await screen.findByText('Camera Active')
    expect(screen.getByRole('button', { name: /Preparing interview questions/i })).toBeDisabled()
    rerender(<HardwareCheckScreen session={{ id: 42 }} />)
    expect(screen.getByText('Session #42')).toBeInTheDocument()
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('gates room entry until candidate face is registered and fully visible', async () => {
    const onProceed = vi.fn()
    const user = userEvent.setup()

    const { rerender } = render(<HardwareCheckScreen onProceed={onProceed} />)

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled()
      expect(screen.getByText('Camera Active')).toBeInTheDocument()
      expect(screen.getByText('24 ms')).toBeInTheDocument()
    })

    // Initially disabled because face is not yet registered
    const enterBtn = screen.getByRole('button', { name: /Enter AI Interview Room/i })
    expect(enterBtn).toBeDisabled()
    expect(screen.getByText(/Please register your face identity above to meet interview norms/i)).toBeInTheDocument()

    // Register face
    const registerBtn = screen.getByRole('button', { name: /Register & Verify Face/i })
    await user.click(registerBtn)
    expect(faceDetectionMock.registerFace).toHaveBeenCalled()

    // Simulate state update post-registration
    rerender(<HardwareCheckScreen onProceed={onProceed} />)

    expect(enterBtn).not.toBeDisabled()
    await user.click(enterBtn)

    expect(onProceed).toHaveBeenCalledWith({
      mode: 'practice',
      stream: mockStream,
      registeredFace: expect.any(Object),
    })
  })

  it('disables entry and alerts when multiple faces are detected', async () => {
    faceDetectionMock.faceCount = 2
    faceDetectionMock.isRegistered = true
    faceDetectionMock.statusMessage = 'Integrity Alert: Multiple faces detected.'

    render(<HardwareCheckScreen onProceed={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText('Camera Active')).toBeInTheDocument()
    })

    expect(screen.getAllByText(/Multiple Faces \(2\)/i).length).toBeGreaterThan(0)
    expect(screen.getByText(/Multiple faces detected. Ensure only the candidate is present/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Enter AI Interview Room/i })).toBeDisabled()
  })
})
