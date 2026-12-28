import { API_BASE_URL } from './config'
import { apiFetch, getAuthHeaders, snapshot } from './session'

async function request(path, plan) {
  const session = snapshot()?.session_id
  if (!session) throw new Error('Sign in to review usage.')
  const response = await apiFetch(API_BASE_URL + path, {
    method: plan ? 'PUT' : 'GET',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: plan ? JSON.stringify({ plan }) : undefined,
  })
  if (session !== snapshot()?.session_id) throw new Error('Session changed.')
  const body = await response.json()
  if (!response.ok) throw new Error(body.detail || 'Unable to load usage.')
  return body
}

export const myUsage = () => request('/me/usage')
export const usageReport = filters => request('/admin/usage?' + new URLSearchParams(filters))
export const assignPlan = (id, plan) => request('/admin/usage/' + encodeURIComponent(id), plan)
