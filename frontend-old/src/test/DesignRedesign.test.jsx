import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '../App'
import AuthModal from '../components/auth/AuthModal'
import { AuthProvider, useAuth } from '../context/AuthContext'
import InterviewWorkspace from '../components/interview/InterviewWorkspace'
import RoadmapWorkspace from '../components/roadmap/RoadmapWorkspace'
import * as interviewEvalApi from '../services/api/interviewEvaluation'
import * as interviewProctoringApi from '../services/api/interviewProctoring'
import * as jobsApi from '../services/api/jobs'
import * as prefsApi from '../services/api/learningPreferences'
import * as roadmapApi from '../services/api/learningRoadmap'
import * as resumesApi from '../services/api/resumes'

describe('Frontend Design & Flow Overhaul', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
    window.history.replaceState({}, '', '/')
    window.scrollTo = vi.fn()
  })

  afterEach(() => {
    cleanup()
  })

  it('syncs navigation destinations to URL pathname and restores route on popstate', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url) => {
        if (String(url).includes('/health')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ status: 'healthy' }),
          })
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([]),
        })
      }),
    )

    const user = userEvent.setup()
    render(<App />)

    expect(window.location.pathname).toBe('/')
    await user.click(screen.getByRole('button', { name: 'Jobs' }))
    expect(window.location.pathname).toBe('/jobs')

    await user.click(screen.getByRole('button', { name: 'Roadmap' }))
    expect(window.location.pathname).toBe('/roadmap')

    window.history.replaceState({ section: 'Jobs', scrollY: 0 }, '', '/jobs')
    fireEvent(window, new PopStateEvent('popstate', { state: { section: 'Jobs', scrollY: 0 } }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Jobs' })).toBeInTheDocument()
    })
  })

  it('traps keyboard focus inside AuthModal, removes developer jargon, and restores trigger focus on Escape', async () => {
    function TriggerHarness() {
      const { openAuthModal } = useAuth()
      return (
        <button type="button" onClick={() => openAuthModal('login')}>
          Open login
        </button>
      )
    }

    const user = userEvent.setup()
    render(
      <AuthProvider>
        <TriggerHarness />
        <AuthModal />
      </AuthProvider>,
    )

    const triggerBtn = screen.getByRole('button', { name: 'Open login' })
    triggerBtn.focus()
    await user.click(triggerBtn)

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeInTheDocument()
    expect(screen.queryByText(/Argon2/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/JWT Bearer/i)).not.toBeInTheDocument()

    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true)
    })

    // Tabbing multiple times stays inside modal dialog
    for (let i = 0; i < 10; i++) {
      await user.tab()
      expect(dialog.contains(document.activeElement)).toBe(true)
    }

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(document.activeElement).toBe(triggerBtn)
  })

  it('lets candidates choose Type answers before requesting camera or mic permissions', async () => {
    const getUserMediaMock = vi.fn()
    navigator.mediaDevices = { getUserMedia: getUserMediaMock }

    vi.spyOn(resumesApi, 'fetchUserResumes').mockResolvedValue([
      { id: 18, original_filename: 'Aaditya_CV.pdf', created_at: '2026-12-01T10:00:00Z' },
    ])
    vi.spyOn(resumesApi, 'fetchResumeAnalysis').mockResolvedValue({
      categorized_skills: { skills: [{ name: 'Python', category: 'Backend' }] },
      structured_resume: { summary: ['Backend developer'] },
    })
    vi.spyOn(interviewEvalApi, 'fetchResumeInterviewSessions').mockResolvedValue([])
    vi.spyOn(interviewProctoringApi, 'discoverResumeGithubRepos').mockResolvedValue({
      discovered_repos: [],
    })
    vi.spyOn(interviewEvalApi, 'quickStartResumeInterview').mockResolvedValue({
      id: 99,
      target_role: 'Full Stack Engineer',
      questions: [
        {
          id: 1,
          question_order: 1,
          question: 'Walk through how you debugged a slow FastAPI endpoint.',
          target_competency: 'Backend Engineering',
        },
      ],
      answers: [],
    })

    const user = userEvent.setup()
    render(<InterviewWorkspace defaultTab="take" />)

    await waitFor(() => {
      expect(screen.getByText('Aaditya_CV.pdf')).toBeInTheDocument()
    })

    const typeBtn = screen.getByRole('button', { name: /Type answers/i })
    expect(typeBtn).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: /Start practice/i }))

    await waitFor(() => {
      expect(
        screen.getByText(/Walk through how you debugged a slow FastAPI endpoint/i),
      ).toBeInTheDocument()
    })
    expect(getUserMediaMock).not.toHaveBeenCalled()
  })

  it('places Today task Start learning CTA before planning controls on RoadmapWorkspace', async () => {
    vi.spyOn(resumesApi, 'fetchUserResumes').mockResolvedValue([
      { id: 1, original_filename: 'Resume.pdf', created_at: '2026-12-01T10:00:00Z' },
    ])
    vi.spyOn(jobsApi, 'fetchJobs').mockResolvedValue([
      { id: 10, title: 'Backend Engineer', company: 'CareerLens' },
    ])
    vi.spyOn(prefsApi, 'fetchLearningPreferences').mockResolvedValue({
      hours_per_week: 6,
      target_completion_date: '2026-12-31',
    })
    vi.spyOn(roadmapApi, 'fetchRoadmapSchedule').mockResolvedValue({
      schedule_status: 'on_track',
      remaining_minimum_hours: 4,
      remaining_maximum_hours: 6,
      estimated_minimum_weeks: 1,
      estimated_maximum_weeks: 1,
    })
    vi.spyOn(roadmapApi, 'fetchLearningRoadmap').mockResolvedValue({
      resume_id: 1,
      job_id: 10,
      total_items: 1,
      roadmap: [
        {
          id: 501,
          skill: 'Docker',
          status: 'missing',
          priority: 'high',
          reason: 'Required for containerized deployments.',
          progress_status: 'not_started',
          minimum_hours: 4,
          maximum_hours: 6,
          effort_available: true,
        },
      ],
    })

    const user = userEvent.setup()
    render(<RoadmapWorkspace onPracticeRetry={vi.fn()} />)

    const jobSelect = await screen.findByLabelText('Target job')
    await user.selectOptions(jobSelect, '10')

    const startBtn = await screen.findByRole('button', { name: 'Start learning' })
    const editPlanBtn = screen.getByRole('button', { name: 'Edit plan' })

    expect(
      editPlanBtn.compareDocumentPosition(startBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save preferences' })).not.toBeInTheDocument()
  })
})
