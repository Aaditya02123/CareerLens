import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import UsagePanel from '../components/auth/UsagePanel'
import { acceptLogin, clearSession } from '../services/api/session'

afterEach(() => {
  cleanup()
  clearSession(false)
  vi.unstubAllGlobals()
})

function setup(admin) {
  acceptLogin({ user: { id: 1 }, access_token: 'token', session_id: 'one' })
  const request = vi.fn(async (url, options) => {
    expect(options.headers.Authorization).toBe('Bearer token')
    if (url.endsWith('/me/usage')) return Response.json({
      admin, plan: 'free', period: '2026-12', metrics: { interviews: { used: 2, reserved: 1, limit: 5 } },
    })
    if (options.method === 'PUT') return Response.json({ id: 1, plan: 'campus' })
    return Response.json({
      period: '2026-12', users: [{ id: 1, plan: 'free', storage_bytes: 100, failed: 0, calls: 1 }],
      plans: { free: {}, campus: {} },
      breakdown: [{ metric: 'tokens', provider: 'groq', model: 'example', status: 'completed',
        events: 1, unpriced: 1, input_tokens: 42, output_tokens: 9 }],
    })
  })
  vi.stubGlobal('fetch', request)
  render(<UsagePanel/>)
  return request
}

it('shows reservations without exposing admin controls to ordinary users', async () => {
  const user = userEvent.setup()
  const request = setup(false)
  await user.click(screen.getByText('Usage and limits'))
  expect(await screen.findByText('1 reserved')).toBeInTheDocument()
  expect(screen.getByRole('progressbar')).toHaveValue(3)
  expect(screen.queryByText('Usage administration')).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledTimes(1)
})

it('shows unavailable rates honestly and changes a plan through the protected endpoint', async () => {
  const user = userEvent.setup()
  const request = setup(true)
  vi.stubGlobal('confirm', () => true)
  await user.click(screen.getByText('Usage and limits'))
  await user.click(await screen.findByText('View report'))
  expect(await screen.findByText('1 without cost data')).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Plan for account 1'), 'campus')
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringMatching(/admin\/usage\/1$/),
    expect.objectContaining({ method: 'PUT', body: '{"plan":"campus"}' })))
})
