import { API_BASE_URL } from './config'

let current = null
let refreshing
let generation = 0
const observers = new Set()
const channel = typeof window !== 'undefined' && 'BroadcastChannel' in window
  ? new window.BroadcastChannel('careerlens-session') : null

function publish(value) {
  current = value
  observers.forEach(notify => notify())
}

export function subscribe(notify) {
  observers.add(notify)
  return () => observers.delete(notify)
}

export const snapshot = () => current
export const getStoredUser = () => current?.user || null
export const getAuthHeaders = () => current ? { Authorization: 'Bearer ' + current.access_token } : null

export function clearSession(broadcast = true) {
  generation++
  publish(null)
  if (broadcast) channel?.postMessage('clear')
}

if (channel) channel.onmessage = () => clearSession(false)

export function acceptLogin(data) {
  if (!data?.access_token || !data.user?.id || !data.session_id) throw new Error('Invalid sign-in response.')
  generation++
  channel?.postMessage('clear')
  publish(data)
}

export function withCookieLock(callback) {
  return navigator.locks?.request ? navigator.locks.request('careerlens-cookie', callback) : callback()
}

export function restoreSession() {
  if (refreshing) return refreshing
  const start = generation
  refreshing = withCookieLock(async () => {
    if (generation !== start) return false
    const response = await fetch(API_BASE_URL + '/auth/refresh', {
      method: 'POST', credentials: 'include', headers: { 'X-CareerLens': 'refresh' },
    })
    if (generation !== start) return false
    if (!response.ok) {
      if (response.status === 401) clearSession(false)
      return false
    }
    const data = await response.json()
    if (start !== generation || !data?.access_token || !data?.user?.id || !data.session_id) return false
    if (current && current.session_id !== data.session_id) {
      clearSession(false)
      return false
    }
    publish(data)
    return true
  }).finally(() => { refreshing = undefined })
  return refreshing
}

// Retry only the same authenticated session, never across an account change.
export async function apiFetch(url, options) {
  const before = current
  const response = options ? await fetch(url, options) : await fetch(url)
  if (response.status !== 401 || !before || before.session_id !== current?.session_id ||
      options?.headers?.Authorization !== 'Bearer ' + before.access_token || !url.startsWith(API_BASE_URL + '/')) return response
  if (before === current && !await restoreSession()) return response
  if (before.session_id !== current?.session_id) return response
  const retry = await fetch(url, { ...options, headers: { ...options.headers, ...getAuthHeaders() } })
  if (retry.status === 401 && before.session_id === current?.session_id) clearSession(false)
  return retry
}
