import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import PersonalData from '../components/auth/PersonalData'
import { acceptLogin, clearSession } from '../services/api/session'
import { downloadPersonal } from '../services/api/personal'

afterEach(() => {
  cleanup()
  clearSession(false)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('saves only explicit choices and confirms version removal', async () => {
  acceptLogin({ user: { id: 4 }, access_token: 'session', session_id: 'sid' })
  const choices = { external_ai: false, repository_ai: false, audio: false, retention_days: 0 }
  let rows = [{ id: 5, filename: 'resume.pdf', version: 1, current: true, created: '2026-01-01', storage: 'cloudinary' }]
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    if (url.endsWith('/privacy')) return Response.json(options.body ? JSON.parse(options.body) : choices)
    if (options.method === 'DELETE') rows = []
    return Response.json(rows)
  }))
  const user = userEvent.setup()
  render(<PersonalData/>)
  expect(await screen.findByText('resume.pdf')).toBeInTheDocument()
  const speech = screen.getByRole('checkbox', { name: /Voice transcription/ })
  expect(speech).not.toBeChecked()
  await user.click(speech)
  await user.click(screen.getByRole('button', { name: 'Save preferences' }))
  await screen.findByText('Privacy preferences saved.')
  expect(JSON.parse(fetch.mock.calls.at(-1)[1].body)).toEqual({ ...choices, audio: true })
  const file = new File(['sample'], 'revised.pdf', { type: 'application/pdf' })
  await user.upload(screen.getByLabelText('Replace resume.pdf'), file)
  await screen.findByText('New version uploaded.')
  const versionCall = fetch.mock.calls.find(([url]) => url.endsWith('/5/versions'))
  expect(versionCall[1].body.get('file').name).toBe('revised.pdf')
  await user.click(screen.getByText('Delete'))
  expect(fetch.mock.calls.some(([, options]) => options.method === 'DELETE')).toBe(false)
  await user.click(screen.getByText('Delete permanently'))
  await waitFor(() => expect(screen.queryByText('resume.pdf')).toBeNull())
  expect(fetch.mock.calls.every(([, options]) => options.headers.Authorization === 'Bearer session')).toBe(true)
})

it('blocks private downloads without an active account', async () => {
  vi.stubGlobal('fetch', vi.fn())
  await expect(downloadPersonal()).rejects.toThrow('Sign in')
  expect(fetch).not.toHaveBeenCalled()
})

it('shows observed availability without making a generation request', async () => {
  acceptLogin({ user: { id: 4 }, access_token: 'session', session_id: 'sid' })
  vi.stubGlobal('fetch', vi.fn(async url => {
    if (url.endsWith('/privacy')) return Response.json({ external_ai: false, repository_ai: false, audio: false, retention_days: 0 })
    if (url.endsWith('/ai-status')) return Response.json({
      evaluation: { providers: [{ provider: 'gemini', status: 'ready', latency_ms: 210 }] },
    })
    return Response.json([])
  }))
  const user = userEvent.setup()
  render(<PersonalData/>)
  await user.click(await screen.findByText('AI service status'))
  await screen.findByText('ready / 210 ms')
  expect(screen.getByText('Gemini')).toBeInTheDocument()
  expect(fetch.mock.calls.at(-1)[0]).toMatch(/me\/ai-status$/)
})
