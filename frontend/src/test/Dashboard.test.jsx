import { clearSession } from '../services/api/session'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dashboard from '../components/dashboard/Dashboard'
import { AuthProvider } from '../context/AuthContext'
import * as resumesApi from '../services/api/resumes'
import * as jobsApi from '../services/api/jobs'
import * as interviewEvalApi from '../services/api/interviewEvaluation'

describe('Dashboard (Overview Page)', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 })))
  })

  afterEach(() => {
    clearSession(false)
    cleanup()
    vi.unstubAllGlobals()
  })

  it('shows honest new-user CTAs with no fabricated scores when no resume is loaded', async () => {
    const onNavigate = vi.fn()
    const user = userEvent.setup()

    render(
      <AuthProvider>
        <Dashboard onNavigate={onNavigate} />
      </AuthProvider>,
    )

    expect(
      screen.getByText(/Prepare for your next role with real evidence/i),
    ).toBeInTheDocument()
    expect(screen.queryByText('84%')).not.toBeInTheDocument()
    expect(screen.queryByText('74%')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Add your résumé/i }))
    expect(onNavigate).toHaveBeenCalledWith('Resume', undefined)

    await user.click(screen.getByRole('button', { name: /Choose a target role/i }))
    expect(onNavigate).toHaveBeenCalledWith('Jobs', undefined)
  })

  it('renders returning-user active preparation state with resume, target role, and sessions', async () => {
    localStorage.setItem('careerlens_auth_token', 'test-jwt')
    localStorage.setItem(
      'careerlens_auth_user',
      JSON.stringify({ id: 7, name: 'Aaditya', email: 'aaditya@example.com' }),
    )

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ session_id: 'one', access_token: 'new', user: { id: 7, name: 'Aaditya', email: 'aaditya@example.com' } }),
        }),
      ),
    )

    vi.spyOn(resumesApi, 'fetchUserResumes').mockResolvedValue([
      {
        id: 18,
        original_filename: 'Aaditya_Backend_CV.pdf',
        created_at: '2026-12-01T10:00:00Z',
      },
    ])
    vi.spyOn(jobsApi, 'fetchRankedJobs').mockResolvedValue([
      {
        job_id: 42,
        title: 'Backend Engineer Intern',
        company: 'Northstar Labs',
      },
    ])
    vi.spyOn(interviewEvalApi, 'fetchResumeInterviewSessions').mockResolvedValue([
      {
        session_id: 9,
        target_role: 'Backend Engineer Intern',
        status: 'completed',
        created_at: '2026-12-02T09:00:00Z',
      },
    ])

    const onNavigate = vi.fn()
    const user = userEvent.setup()

    render(
      <AuthProvider>
        <Dashboard onNavigate={onNavigate} />
      </AuthProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText(/Aaditya_Backend_CV\.pdf/i)).toBeInTheDocument()
      expect(screen.getAllByText(/Backend Engineer Intern/i).length).toBeGreaterThan(0)
    })

    await user.click(screen.getByRole('button', { name: /Resume practice/i }))
    expect(onNavigate).toHaveBeenCalledWith('Interviews', { jobId: 42 })
  })

  it('stores track focus preference cleanly in localStorage', async () => {
    const user = userEvent.setup()

    render(
      <AuthProvider>
        <Dashboard onNavigate={vi.fn()} />
      </AuthProvider>,
    )

    const profBtn = screen.getByRole('button', { name: /^Professional$/i })
    await user.click(profBtn)
    expect(localStorage.getItem('careerlens-track')).toBe('professional')
  })
})
