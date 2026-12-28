import { API_BASE_URL } from './config'
import { apiFetch, getAuthHeaders, snapshot } from './session'

export const backgroundEnabled = import.meta.env.VITE_BACKGROUND_TASKS === 'true'
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

async function request(path, method = 'GET', data) {
  const sid = snapshot()?.session_id
  if (!sid) throw new Error('Sign in to view your tasks.')
  const response = await apiFetch(API_BASE_URL + '/tasks' + path, {
    method, headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  const body = await response.json()
  if (sid !== snapshot()?.session_id) throw new Error('Session changed.')
  if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Unable to load task.')
  return body
}

export const recentTasks = () => request('')
export const readTask = id => request('/' + encodeURIComponent(id))
export const cancelTask = id => request('/' + encodeURIComponent(id), 'DELETE')

function publish(task) {
  const detail = { ...task }
  delete detail.result
  window.dispatchEvent(new CustomEvent('careerlens-task', { detail }))
}

export async function submitTask(spec) {
  const task = await request('', 'POST', spec)
  publish(task)
  return task
}

export async function waitForTask(task, sid = snapshot()?.session_id) {
  let delay = 700
  let failures = 0
  const until = Date.now() + 900000
  while (!task.finished) {
    await pause(delay)
    if (sid !== snapshot()?.session_id) throw new Error('Session changed.')
    if (Date.now() > until) throw new Error('Still waiting. Check Tasks for the saved result.')
    try {
      task = await readTask(task.id)
      failures = 0
    } catch (error) {
      if (++failures >= 3) throw error
    }
    delay = Math.min(4000, delay * 1.4)
    publish(task)
  }
  if (task.state !== 'completed') throw new Error(task.error || 'Task cancelled.')
  return task.result
}

export async function taskFetch(spec, url, options) {
  if (!backgroundEnabled) return apiFetch(url, options)
  const payload = options?.body ? { ...spec, options: JSON.parse(options.body) } : spec
  const result = await waitForTask(await submitTask(payload))
  return Response.json(result)
}

export async function submitAssessments(sessionId, ids) {
  const tasks = await request('/assessments', 'POST', { session_id: sessionId, answer_ids: ids })
  tasks.forEach(publish)
  return tasks
}
