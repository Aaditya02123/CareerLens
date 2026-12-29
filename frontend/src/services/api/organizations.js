import { apiFetch, getAuthHeaders, snapshot } from './session'
import { API_BASE_URL } from './config'

export const organizationRequest = (path = '', method, data) => request('/organizations' + path, method, data)
export const codingRequest = (scope, path = '', data) =>
  request('/coding/' + scope + path, data ? 'POST' : 'GET', data)
export const directory = after => request('/admin/organizations' + (after ? '?after=' + after : ''))
export const govern = (id, data) => request('/admin/organizations/' + id, 'PATCH', data)
export const operations = () => request('/admin/operations')

async function request(path, method = 'GET', data) {
  const session = snapshot()?.session_id
  const headers = getAuthHeaders()
  if (!headers) throw new Error('Sign in to manage organizations.')
  const multipart = data instanceof FormData
  const res = await apiFetch(API_BASE_URL + path, {
    method, headers: multipart ? headers : { ...headers, 'Content-Type': 'application/json' },
    body: multipart ? data : data && JSON.stringify(data),
  })
  if (session !== snapshot()?.session_id) throw new Error('Session changed.')
  if (res.ok && res.headers.get('content-type')?.startsWith('text/csv')) return res.blob()
  if (res.status === 204) return null
  const result = await res.json()
  if (!res.ok) {
    const error = new Error(typeof result.detail === 'string' ? result.detail : 'Check your inputs and try again.')
    error.status = res.status
    throw error
  }
  return result
}
