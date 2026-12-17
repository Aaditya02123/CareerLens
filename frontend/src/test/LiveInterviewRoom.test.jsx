// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LiveInterviewRoom from '../components/interview/LiveInterviewRoom'
import {
  submitInterviewAnswer,
  fetchModelAnswerComparison,
  recordProctoringEvent,
  requestAdaptiveDecision,
} from '../services/api/interviewProctoring'

vi.mock('../services/api/interviewProctoring', () => ({
  submitInterviewAnswer: vi.fn(),
  fetchModelAnswerComparison: vi.fn(),
  recordProctoringEvent: vi.fn().mockResolvedValue({}),
  requestAdaptiveDecision: vi.fn().mockResolvedValue({ outcome: 'continue', follow_up_question: null }),
  syncInterviewGapsToRoadmap: vi.fn().mockResolvedValue({ added_count: 1 }),
}))

let speechMockState = {
  isListening: true,
  transcript: '',
  interimTranscript: '',
  startListening: vi.fn(),
  stopListening: vi.fn(),
  resetTranscript: vi.fn(),
  setTranscript: vi.fn(),
  onFinalChunk: null,
}

vi.mock('../hooks/useSpeechRecognition', () => ({
  useSpeechRecognition: (options) => {
    speechMockState.onFinalChunk = options?.onFinalChunk
    return speechMockState
  },
}))

vi.mock('../hooks/useSpeechSynthesis', () => ({
  useSpeechSynthesis: () => ({
    isSpeaking: false,
    speak: vi.fn(),
    cancel: vi.fn(),
  }),
}))

vi.mock('../hooks/useAudioMeter', () => ({
  useAudioMeter: () => ({
    audioLevel: 45,
    isSpeaking: true,
    stopMeter: vi.fn(),
  }),
}))

let cameraResult = null
vi.mock('../hooks/useCameraMonitor', () => ({
  useCameraMonitor: () => cameraResult,
  insideGuide: vi.fn(),
}))

let faceDetectionMockState = {
  faceCount: 1,
  isFaceAligned: true,
  faceBoxes: [{ x: 30, y: 20, width: 40, height: 60 }],
  isRegistered: true,
  registeredProfile: { verified: true },
}

vi.mock('../hooks/useFaceDetection', () => ({
  useFaceDetection: () => faceDetectionMockState,
}))

const mockSession = {
  id: 42,
  questions: [
    {
      id: 101,
      question_order: 1,
      question: 'Walk me through how you built Plugs with FastAPI and Playwright.',
      target_competency: 'System Architecture',
      assessment_objective: 'Evaluate architecture and concurrency trade-offs.',
      supporting_resume_evidence: 'Plugs — LinkedIn Outreach Assistant | FastAPI / Playwright / MongoDB',
    },
    {
      id: 102,
      question_order: 2,
      question: 'How do you handle rate-limiting and session rotation?',
      target_competency: 'Reliability Engineering',
      assessment_objective: 'Evaluate resiliency patterns under rate limits.',
      supporting_resume_evidence: 'Outreach Assistant integration',
    },
  ],
}

describe('LiveInterviewRoom', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue()
    speechMockState = {
      isListening: true,
      transcript: '',
      interimTranscript: '',
      startListening: vi.fn(),
      stopListening: vi.fn(),
      resetTranscript: vi.fn(),
      setTranscript: vi.fn(),
      onFinalChunk: null,
    }
    faceDetectionMockState = {
      faceCount: 1,
      isFaceAligned: true,
      faceBoxes: [{ x: 30, y: 20, width: 40, height: 60 }],
      isRegistered: true,
      registeredProfile: { verified: true },
    }
  })

  afterEach(() => {
    cleanup()
    cameraResult = null
    vi.useRealTimers()
  })

  it('exits fullscreen before returning to the interviews page', async () => {
    Object.defineProperty(document, 'fullscreenElement', { value: document.documentElement, configurable: true })
    document.exitFullscreen = vi.fn(async () => {
      Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true })
      document.dispatchEvent(new Event('fullscreenchange'))
    })
    const onExit = vi.fn()
    try {
      render(<LiveInterviewRoom session={mockSession} mode="proctored" onExit={onExit} />)
      fireEvent.click(screen.getByText('Exit Room'))
      await waitFor(() => expect(onExit).toHaveBeenCalledOnce())
      expect(document.exitFullscreen).toHaveBeenCalledOnce()
      expect(recordProctoringEvent).not.toHaveBeenCalled()
    } finally {
      delete document.fullscreenElement
      delete document.exitFullscreen
    }
  })

  it('cleans spoken fillers and keeps manual edits and negations', () => {
    render(<LiveInterviewRoom session={mockSession} mode="practice" />)
    const field = screen.getByPlaceholderText(/Speak clearly into your microphone/i)
    fireEvent.change(field, { target: { value: 'Typed um.' } })
    act(() => speechMockState.onFinalChunk('Um, i did not uh like that index'))
    expect(field.value).toBe('Typed um. I did not like that index.')
  })

  it('renders question, competency, resume evidence, and live audio indicator', () => {
    render(<LiveInterviewRoom session={mockSession} resumeTitle="Plugs Full Stack Resume" />)

    expect(screen.getByText('Live AI Interview Room')).toBeInTheDocument()
    expect(screen.getByText('Plugs Full Stack Resume')).toBeInTheDocument()
    expect(screen.getByText('Question 1 of 2')).toBeInTheDocument()
    expect(
      screen.getByText('"Walk me through how you built Plugs with FastAPI and Playwright."')
    ).toBeInTheDocument()
    expect(screen.getByText('System Architecture')).toBeInTheDocument()
    expect(
      screen.getByText('Plugs — LinkedIn Outreach Assistant | FastAPI / Playwright / MongoDB')
    ).toBeInTheDocument()
    expect(screen.getByText('Hearing Your Voice (Speaking)')).toBeInTheDocument()
    expect(screen.getByText('45%')).toBeInTheDocument()
  })

  it('displays spoken words in real time in the dialogue box as user speaks', () => {
    speechMockState.interimTranscript = 'In Plugs I designed the scraper'
    render(<LiveInterviewRoom session={mockSession} mode="practice" />)

    const textarea = screen.getByPlaceholderText(
      /Speak clearly into your microphone, or type and edit your answer directly here/i
    )
    expect(textarea.value).toBe('In Plugs I designed the scraper')
    expect(screen.getByText(/Live Voice Stream:/i)).toBeInTheDocument()
    expect(screen.getByText(/"In Plugs I designed the scraper"/i)).toBeInTheDocument()
  })

  it('allows candidate to type/edit response and submit successfully to next question', async () => {
    const user = userEvent.setup()

    submitInterviewAnswer.mockResolvedValueOnce({
      id: 42,
      status: 'in_progress',
      answers: [{ id: 999, question_order: 1, answer: 'I architected Plugs using modular FastAPI routers.' }],
    })
    fetchModelAnswerComparison.mockResolvedValueOnce({
      sample_model_answer: 'In Plugs, I isolated browser drivers in worker pools...',
      key_rubric_points: ['Driver pool pooling', 'Backoff retries'],
    })

    render(<LiveInterviewRoom session={mockSession} mode="practice" />)

    const textarea = screen.getByPlaceholderText(
      /Speak clearly into your microphone, or type and edit your answer directly here/i
    )
    fireEvent.change(textarea, { target: { value: 'I architected Plugs using modular FastAPI routers.' } })

    expect(textarea.value).toBe('I architected Plugs using modular FastAPI routers.')
    expect(screen.getByText(/7 words/i)).toBeInTheDocument()

    const submitBtn = screen.getByRole('button', { name: /Submit Answer/i })
    await user.click(submitBtn)

    await waitFor(() => {
      expect(submitInterviewAnswer).toHaveBeenCalledWith(
        42,
        101,
        1,
        'I architected Plugs using modular FastAPI routers.'
      )
      expect(fetchModelAnswerComparison).not.toHaveBeenCalled()
    })

    // Confirms acceptance feedback toast was shown, NO coaching modal interrupted mid-interview, and advanced to Question 2
    await waitFor(() => {
      expect(screen.queryByText(/EXEMPLAR ANSWER COACHING & GAP ANALYSIS/i)).not.toBeInTheDocument()
      expect(screen.getByText(/Question 1 Accepted!/i)).toBeInTheDocument()
      expect(screen.getByText('Question 2 of 2')).toBeInTheDocument()
      expect(
        screen.getByText('"How do you handle rate-limiting and session rotation?"')
      ).toBeInTheDocument()
    })
  })

  it('shows proctor warning modal upon tab switch in proctored mode', async () => {
    const user = userEvent.setup()
    render(<LiveInterviewRoom session={mockSession} mode="proctored" />)

    expect(screen.getByText(/Verified Clean \(0\/3 Warnings\)/i)).toBeInTheDocument()

    // Trigger tab switch (document hidden)
    act(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(screen.getByText(/Proctor Warning 1 of 3/i)).toBeInTheDocument()
    expect(screen.getByText(/You navigated away from the assessment window/i)).toBeInTheDocument()

    // Dismiss warning
    const dismissBtn = screen.getByRole('button', { name: /I Understand — Return to Interview/i })
    await user.click(dismissBtn)

    expect(screen.queryByText(/Proctor Warning 1 of 3/i)).not.toBeInTheDocument()
    expect(screen.getByText(/1 \/ 3 Warnings Used/i)).toBeInTheDocument()
  })

  it('ejects and disqualifies candidate when violations exceed 3 times in proctored mode', () => {
    render(<LiveInterviewRoom session={mockSession} mode="proctored" />)

    // Simulate 4 tab switches spaced past the 1200ms debounce
    const dateNowSpy = vi.spyOn(Date, 'now')
    let mockTime = 1000000

    for (let i = 1; i <= 4; i++) {
      mockTime += 1500
      dateNowSpy.mockReturnValue(mockTime)
      act(() => {
        Object.defineProperty(document, 'hidden', { value: true, configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
      })
    }

    // Verify disqualification screen is presented with explicit reason & violation audit trail
    expect(screen.getByText('Live Assessment Terminated')).toBeInTheDocument()
    expect(screen.getByText(/You violated assessment integrity policies more than 3 times/i)).toBeInTheDocument()
    expect(screen.getByText(/Recorded Violation Audit Trail:/i)).toBeInTheDocument()
    expect(screen.getAllByText(/Tab Switch Detected/i).length).toBe(5)

    dateNowSpy.mockRestore()
  })

  it('gives one warning after five continuous seconds outside the guide', () => {
    vi.useFakeTimers()
    const room = () => <LiveInterviewRoom session={mockSession} mode="proctored" />
    cameraResult = { count: 1, aligned: false }
    const { rerender } = render(room())
    act(() => vi.advanceTimersByTime(4999))
    expect(recordProctoringEvent).not.toHaveBeenCalled()
    cameraResult = { count: 1, aligned: true }
    rerender(room())
    act(() => vi.advanceTimersByTime(1000))
    expect(recordProctoringEvent).not.toHaveBeenCalled()
    cameraResult = { count: 0, aligned: false }
    rerender(room())
    act(() => vi.advanceTimersByTime(5000))
    expect(screen.getByText(/Detected: Face Out of View for 5 Seconds/i)).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(8000))
    expect(recordProctoringEvent).toHaveBeenCalledTimes(1)
    expect(recordProctoringEvent).toHaveBeenCalledWith(42, 'no_face', 'medium', expect.any(Object))
  })

  it('counts a persistent phone once and keeps practice private', () => {
    cameraResult = { count: 1, aligned: true, object: 'cell phone' }
    const { rerender } = render(<LiveInterviewRoom session={mockSession} mode="practice" />)
    expect(recordProctoringEvent).not.toHaveBeenCalled()
    rerender(<LiveInterviewRoom session={mockSession} mode="proctored" />)
    expect(screen.getByText(/Detected: Mobile Phone Detected/i)).toBeInTheDocument()
    expect(recordProctoringEvent).toHaveBeenCalledWith(42, 'phone_detected', 'medium', expect.any(Object))
  })

  it('triggers multiple faces warning and proctoring alert when extra persons are in view', () => {
    faceDetectionMockState.faceCount = 2
    render(<LiveInterviewRoom session={mockSession} mode="proctored" />)

    expect(screen.getByText(/ALERT: Multiple Faces \(2\)/i)).toBeInTheDocument()
    expect(
      screen.getByText(/⚠️ INTEGRITY ALERT: Multiple Faces Detected in Camera Frame!/i)
    ).toBeInTheDocument()
    expect(screen.getByText(/Proctor Warning 1 of 3/i)).toBeInTheDocument()
    expect(screen.getByText(/Multiple individuals were detected in your camera frame/i)).toBeInTheDocument()
  })

  it('triggers fullscreen exit security lockdown in proctored mode', async () => {
    const user = userEvent.setup()
    render(<LiveInterviewRoom session={mockSession} mode="proctored" />)

    // Simulate exiting fullscreen
    act(() => {
      Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true })
      document.dispatchEvent(new Event('fullscreenchange'))
    })

    expect(screen.getByText(/Fullscreen Mode Required/i)).toBeInTheDocument()
    expect(screen.getByText(/Security Lockdown Required/i)).toBeInTheDocument()
    expect(screen.getByText(/Proctor Warning 1 of 3/i)).toBeInTheDocument()

    // Clicking Enter Fullscreen & Resume re-requests fullscreen
    const resumeBtn = screen.getByRole('button', { name: /Enter Fullscreen & Resume/i })
    await user.click(resumeBtn)
  })

  it('detects window shortening and screen resizing in proctored mode', () => {
    render(<LiveInterviewRoom session={mockSession} mode="proctored" />)

    // Simulate window resizing below allowed threshold
    act(() => {
      Object.defineProperty(window, 'innerWidth', { value: 700, configurable: true })
      Object.defineProperty(window, 'innerHeight', { value: 500, configurable: true })
      window.dispatchEvent(new Event('resize'))
    })

    expect(screen.getByText(/Fullscreen Mode Required/i)).toBeInTheDocument()
    expect(screen.getByText(/Window Shortened \/ Split-Screen Detected/i)).toBeInTheDocument()
  })

  it('renders live GitHub code snippet card and injects adaptive escalation follow-up', async () => {
    const user = userEvent.setup()
    const repoSession = {
      id: 99,
      questions: [
        {
          ...mockSession.questions[0],
          code_context: {
            repo: 'octo/plugs',
            file_path: 'app/routes.py',
            start_line: 12,
            end_line: 15,
            language: 'python',
            code: "async def scrape():\n    return await worker.run()",
            focus_hint: 'Inspect async concurrency handling.',
          },
        },
        mockSession.questions[1],
      ],
    }

    submitInterviewAnswer.mockResolvedValueOnce({
      id: 99,
      answers: [{ id: 501, answer: 'We used an async queue with worker pooling.' }],
    })
    fetchModelAnswerComparison.mockResolvedValueOnce({
      sample_model_answer: 'Exemplar',
      key_rubric_points: [],
    })
    requestAdaptiveDecision.mockResolvedValueOnce({
      outcome: 'ask_follow_up',
      follow_up_question: {
        id: 201,
        question_order: 1001,
        question: 'How do you prevent race conditions when two workers grab the same job?',
        question_category: 'project_based',
        difficulty: 'hard',
        target_competency: 'System Architecture',
        assessment_objective: 'Escalate to concurrency internals.',
        is_follow_up: true,
        code_context: repoSession.questions[0].code_context,
      },
    })

    const onAnswerSaved = vi.fn()
    render(<LiveInterviewRoom session={repoSession} mode="practice" onAnswerSaved={onAnswerSaved} />)

    const codeCard = screen.getByTestId('live-code-context-card')
    expect(codeCard).toHaveTextContent('octo/plugs')
    expect(codeCard).toHaveTextContent('app/routes.py')
    expect(codeCard).toHaveTextContent('L12–15')
    expect(codeCard).toHaveTextContent('async def scrape():')

    const textarea = screen.getByPlaceholderText(
      /Speak clearly into your microphone, or type and edit your answer directly here/i
    )
    fireEvent.change(textarea, { target: { value: 'We used an async queue with worker pooling.' } })
    await user.click(screen.getByRole('button', { name: /Submit Answer/i }))

    await waitFor(() => {
      expect(screen.getByText('Adaptive Escalation')).toBeInTheDocument()
      expect(
        screen.getByText('"How do you prevent race conditions when two workers grab the same job?"')
      ).toBeInTheDocument()
    })

    // Answer the follow-up and final question to verify grading is queued on completion
    submitInterviewAnswer.mockResolvedValueOnce({
      id: 99,
      answers: [{ id: 502, answer: 'Using database row locks.' }],
    })
    fireEvent.change(textarea, { target: { value: 'Using database row locks.' } })
    await user.click(screen.getByRole('button', { name: /Submit Answer/i }))
    await waitFor(() => expect(screen.getByText('Question 3 of 3')).toBeInTheDocument())

    submitInterviewAnswer.mockResolvedValueOnce({
      id: 99,
      answers: [{ id: 503, answer: 'Token bucket rate limiting.' }],
    })
    fireEvent.change(textarea, { target: { value: 'Token bucket rate limiting.' } })
    await user.click(screen.getByRole('button', { name: /Submit Answer/i }))

    await waitFor(() => {
      expect(onAnswerSaved).toHaveBeenCalledWith(99, 503)
    })
  })

  it('keeps practice mode private without proctor warnings or integrity telemetry on tab switch', () => {
    render(<LiveInterviewRoom session={mockSession} mode="practice" />)

    act(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('blur'))
    })

    expect(screen.queryByText(/Proctor Warning/i)).not.toBeInTheDocument()
    expect(recordProctoringEvent).not.toHaveBeenCalled()
  })
})
