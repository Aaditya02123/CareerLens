import { acceptLogin, clearSession } from '../services/api/session'
import { afterEach, expect, it, vi } from 'vitest'
import { connectGitHub } from '../services/api/githubOAuth'
import { fetchUserResumes } from '../services/api/resumes'
import { fetchLearningPreferences, saveLearningPreferences } from '../services/api/learningPreferences'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  clearSession(false)
  localStorage.clear()
})

it('does not make requests for an assumed development user', async () => {
  vi.stubGlobal('fetch', vi.fn())
  await expect(fetchUserResumes()).rejects.toThrow('sign in')
  await expect(fetchLearningPreferences()).rejects.toThrow('sign in')
  await expect(saveLearningPreferences()).rejects.toThrow('sign in')
  expect(fetch).not.toHaveBeenCalled()
})

it('rejects an unexpected authorization destination and closes the popup', async () => {
  const popup = { close: vi.fn(), location: { replace: vi.fn() } }
  vi.spyOn(window, 'open').mockReturnValue(popup)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true, json: async () => ({ authorize_url: 'https://unrelated.example/login/oauth/authorize' }),
  }))
  await expect(connectGitHub()).rejects.toThrow('Invalid GitHub')
  expect(popup.location.replace).not.toHaveBeenCalled()
  expect(popup.close).toHaveBeenCalled()
})

it('accepts only matching callback state and exchanges the code with the signed-in API', async () => {
  const channel = { close: vi.fn() }
  vi.stubGlobal('BroadcastChannel', class { constructor() { return channel } })
  const popup = { close: vi.fn(), location: { replace: () => {
    channel.onmessage({ data: { state: 'different', code: 'wrong' } })
    channel.onmessage({ data: { state: 'expected', code: 'correct' } })
  } } }
  vi.spyOn(window, 'open').mockReturnValue(popup)
  acceptLogin({ access_token: 'signed', session_id: 'one', user: { id: 7 } })
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({
      authorize_url: 'https://github.com/login/oauth/authorize', state: 'expected',
    }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ username: 'example' }) }))
  await expect(connectGitHub()).resolves.toEqual({ username: 'example' })
  const [url, options] = fetch.mock.calls[1]
  expect(url).toMatch(/github\/oauth\/callback$/)
  expect(options.headers.Authorization).toBe('Bearer signed')
  expect(JSON.parse(options.body)).toEqual({ code: 'correct', state: 'expected' })
  expect(channel.close).toHaveBeenCalled()
})
