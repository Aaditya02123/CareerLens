import { apiFetch, getAuthHeaders } from './session'
import { API_BASE_URL } from './config'

export async function organizationRequest(path = '', method = 'GET', data) {
  const headers = getAuthHeaders()
  if (!headers) throw new Error('Sign in to manage organizations.')
  const res = await apiFetch(API_BASE_URL + '/organizations' + path, {
    method, headers: { ...headers, 'Content-Type': 'application/json' },
    body: data && JSON.stringify(data),
  })
  if (res.status === 204) return null
  const result = await res.json()
  if (!res.ok) throw new Error(typeof result.detail === 'string' ? result.detail : 'Check your inputs and try again.')
  return result
}
