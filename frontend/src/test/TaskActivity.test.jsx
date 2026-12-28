import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import TaskActivity from '../components/layout/TaskActivity'
import { apiFetch } from '../services/api/session'
import { waitForTask, submitTask } from '../services/api/tasks'

vi.mock('../services/api/session', () => ({
  apiFetch: vi.fn(), getStoredUser: () => ({ id: 1 }), snapshot: () => ({ session_id: 'one' }),
  getAuthHeaders: () => ({ Authorization: 'Bearer test' }),
}))

const job = { id: 'aaa', kind: 'analysis', state: 'queued', finished: null }
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('restores queued work and cancels it from the activity panel', async () => {
  apiFetch.mockImplementation(async (url, options) => Response.json(options.method === 'DELETE'
    ? { ...job, state: 'cancelled', finished: 123 } : [job]))
  render(<TaskActivity/>)
  fireEvent.click(await screen.findByText(/analysis.*queued/i))
  fireEvent.click(await screen.findByText('Cancel'))
  expect(await screen.findByText(/cancelled/)).toBeInTheDocument()
  expect(apiFetch).toHaveBeenCalledWith(expect.stringMatching(/tasks\/aaa$/), expect.objectContaining({ method: 'DELETE' }))
})

it('waits through retrying and returns only the completed result', async () => {
  vi.useFakeTimers()
  for (const item of [job, { ...job, state: 'retrying' },
    { ...job, state: 'completed', finished: 123, result: { skills: ['SQL'] } }]) {
    apiFetch.mockResolvedValueOnce(Response.json(item))
  }
  const result = waitForTask(await submitTask({ kind: 'analysis', filename: 'test.docx' }))
  await vi.advanceTimersByTimeAsync(2000)
  await expect(result).resolves.toEqual({ skills: ['SQL'] })
  expect(apiFetch).toHaveBeenCalledTimes(3)
})

it('submits the real interview client payload in worker mode and polls the returned ID', async () => {
  vi.stubEnv('VITE_BACKGROUND_TASKS', 'true')
  vi.resetModules()
  try {
    const { quickStartResumeInterview } = await import('../services/api/interviewEvaluation')
    apiFetch.mockResolvedValueOnce(Response.json({ ...job, kind: 'interview' }, { status: 202 }))
      .mockResolvedValueOnce(Response.json({ ...job, kind: 'interview', state: 'completed', finished: 123, result: { id: 42 } }))
    await expect(quickStartResumeInterview(7, { question_count: 4 })).resolves.toEqual({ id: 42 })
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toMatchObject({
      kind: 'interview', resource: 7, options: { question_count: 4 },
    })
    expect(apiFetch.mock.calls[1][0]).toMatch(/tasks\/aaa$/)
  } finally {
    vi.unstubAllEnvs()
    vi.resetModules()
  }
})
