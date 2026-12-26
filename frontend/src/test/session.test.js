import { afterEach, expect, it, vi } from 'vitest'
import { acceptLogin, apiFetch, clearSession, getAuthHeaders, restoreSession, snapshot } from '../services/api/session'
import { API_BASE_URL } from '../services/api/config'

const first = { access_token: 'one', user: { id: 1 }, session_id: 'device' }
const profile = API_BASE_URL + '/auth/me'
const expired = () => new Response(null, { status: 401 })
afterEach(() => {
  clearSession(false)
  vi.unstubAllGlobals()
})

it('shares one refresh across simultaneous requests and retries with the replacement bearer', async () => {
  acceptLogin(first)
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    if (url.endsWith('/refresh')) return Response.json({ ...first, access_token: 'two' })
    return options.headers.Authorization === 'Bearer two' ? Response.json(first.user) : expired()
  }))
  const responses = await Promise.all([1, 2].map(() => apiFetch(profile, { headers: getAuthHeaders() })))
  expect(responses.every(result => result.ok)).toBe(true)
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/refresh'))).toEqual([
    [API_BASE_URL + '/auth/refresh', { method: 'POST', headers: { 'X-CareerLens': 'refresh' }, credentials: 'include' }],
  ])
})

it('drops revoked sessions without retrying writes', async () => {
  acceptLogin(first)
  vi.stubGlobal('fetch', vi.fn(async () => expired()))
  await apiFetch(profile, { method: 'POST', headers: getAuthHeaders() })
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(snapshot()).toBeNull()
})

it('never retries a request under another login', async () => {
  acceptLogin(first)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(expired())
    .mockResolvedValueOnce(Response.json({ ...first, session_id: 'different', user: { id: 2 } })))
  await apiFetch(profile, { headers: getAuthHeaders() })
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(snapshot()).toBeNull()
})

it('does not restore an in-flight session after sign out', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(first)))
  const restoration = restoreSession()
  clearSession(false)
  expect(await restoration).toBe(false)
  expect(snapshot()).toBeNull()
})
