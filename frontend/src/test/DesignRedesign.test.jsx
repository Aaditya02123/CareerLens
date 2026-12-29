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

  it('pins only explicitly inspected Project Defence repositories and resets stale previews', async () => {
    const user = userEvent.setup()
    const url = 'https://github.com/demo/project'
    const sha = 'a'.repeat(40)
    vi.spyOn(resumesApi, 'fetchUserResumes').mockResolvedValue([{ id: 18, original_filename: 'Example.pdf' }])
    vi.spyOn(resumesApi, 'fetchResumeAnalysis').mockResolvedValue({})
    vi.spyOn(interviewEvalApi, 'fetchResumeInterviewSessions').mockResolvedValue([])
    const start = vi.spyOn(interviewEvalApi, 'quickStartResumeInterview').mockRejectedValue(new Error('Offline'))
    vi.spyOn(interviewProctoringApi, 'discoverResumeGithubRepos').mockResolvedValue({
      discovered_repos: [{ full_name: 'demo/project', html_url: url }],
    })
    const inspect = vi.spyOn(interviewProctoringApi, 'analyzeResumeGithubRepos').mockResolvedValue({
      dossiers: [{
        repo_full_name: 'demo/project', commit_sha: sha, detected_frameworks: [],
        authenticity_signals: { analyzed_commit_count: 1, is_fork: true },
        evidence_index: {
          commit: sha, coverage: { 'main.py': 'parsed' }, eligible_files: 1, folders: ['.'],
          symbols: [{ file: 'main.py', symbol: 'login', start: 2, end: 4, calls: [], topics: [], possible_links: [] }],
        },
      }],
    })
    render(<InterviewWorkspace defaultTab="take" />)
    const option = await screen.findByRole('checkbox', { name: 'demo/project' })
    expect(option).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Project Defence' }))
    const begin = screen.getByRole('button', { name: /Start practice/i })
    await user.click(begin)
    expect(start).not.toHaveBeenCalled()
    await user.click(option)
    const preview = screen.getByRole('button', { name: 'Inspect selection' })
    await user.click(preview)
    expect(inspect).toHaveBeenCalledWith(18, { repoUrls: [url], githubToken: '' })
    expect(await screen.findByRole('link', { name: /main.py/ })).toHaveAttribute('href', url + '/blob/' + sha + '/main.py#L2-L4')
    await user.click(option)
    expect(screen.queryByText('login')).not.toBeInTheDocument()
    await user.click(option)
    await user.click(preview)
    await user.click(begin)
    expect(start).toHaveBeenCalledWith(18, expect.objectContaining({
      interview_type: 'project_based', github_repo_urls: [url], github_commits: { 'demo/project': sha },
    }))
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
