import { API_BASE_URL } from './config'
import { acceptLogin, apiFetch, clearSession, getAuthHeaders, withCookieLock } from './session'

export { getAuthHeaders, getStoredUser } from './session'

export async function authRequest(path, payload, method = 'POST', authenticated = false) {
  const send = authenticated ? apiFetch : fetch
  const response = await send(API_BASE_URL + '/auth/' + path, {
    method, credentials: 'include',
    headers: { ...(payload ? { 'Content-Type': 'application/json' } : {}),
      ...(authenticated ? getAuthHeaders() : {}) },
    body: payload ? JSON.stringify(payload) : undefined,
  })
  if (response.status === 204) return null
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const delay = Number(response.headers?.get('Retry-After'))
    throw new Error(delay ? 'Too many attempts. Retry in ' + Math.ceil(delay / 60) + ' min.'
      : data?.detail || 'Request failed. Please retry.')
  }
  return data
}

export function loginUser(credentials) {
  return withCookieLock(async () => {
    const data = await authRequest('login', credentials)
    acceptLogin(data)
    return data.user
  })
}

export async function logout(all = false) {
  await authRequest(all ? 'logout-all' : 'logout', null, 'POST', true)
  clearSession()
}
