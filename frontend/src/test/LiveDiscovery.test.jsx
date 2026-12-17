import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, it, expect, vi } from 'vitest'
import LiveDiscovery from '../components/jobs/LiveDiscovery'
import { applications, jobRequest, trackJob } from '../services/api/jobs'

vi.mock('../services/api/jobs', () => ({
  applications: vi.fn(), jobRequest: vi.fn(), trackJob: vi.fn(), fetchJob: vi.fn(),
}))

afterEach(cleanup)

it('searches with editable roles and records an external application only after confirmation', async () => {
  const user = userEvent.setup()
  const job = { id: 8, title: 'Python intern', source: 'indeed', source_url: 'https://example.org/intern' }
  jobRequest.mockResolvedValueOnce({ roles: ['Analyst', 'Python intern'], experience_level: 'Entry' })
    .mockResolvedValueOnce({ roles: ['Python intern'], warnings: [], results: [{
      job, job_id: 8, hybrid_score: 0.82, readiness: 'Ready now',
      proof: [{ excerpt: 'Built a dashboard', skill: 'Python', source_type: 'project' }],
    }] })
  applications.mockResolvedValue([])
  render(<LiveDiscovery resume={{ id: 1 }} onActive={vi.fn()} />)
  await user.click(screen.getByText('Suggest roles'))
  await user.click(screen.getByLabelText('Remove Analyst'))
  await user.click(screen.getByText('Find live jobs'))
  expect(jobRequest).toHaveBeenLastCalledWith('/jobs/discover/resumes/1', expect.objectContaining({ custom_query: 'Python intern' }))
  expect(screen.getByText(/Built a dashboard/)).toBeVisible()
  const link = screen.getByRole('link')
  expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  link.addEventListener('click', event => event.preventDefault())
  await user.click(link)
  expect(trackJob).not.toHaveBeenCalled()
  await user.click(screen.getByText('Yes, track as applied'))
  expect(trackJob).toHaveBeenCalledWith(8, 'applied', undefined)
})
