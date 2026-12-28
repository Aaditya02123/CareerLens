import { backgroundEnabled, submitTask, waitForTask } from './tasks'
import { apiFetch } from './session'
import { getAuthHeaders, getStoredUser } from './auth'
import { API_BASE_URL } from './config'

async function readJsonResponse(response) {
  let body = null

  try {
    body = await response.json()
  } catch {
    body = null
  }

  if (!response.ok) {
    const message =
      body?.detail ||
      'CareerLens could not complete this job request.'

    throw new Error(message)
  }

  return body
}

export async function fetchJobs({
  title = '',
  location = '',
  experienceLevel = '',
  source = '',
  limit = 50,
  offset = 0,
} = {}) {
  const params = new URLSearchParams()

  if (title.trim()) {
    params.set('title', title.trim())
  }

  if (location.trim()) {
    params.set('location', location.trim())
  }

  if (experienceLevel) {
    params.set('experience_level', experienceLevel)
  }

  if (source.trim()) {
    params.set('source', source.trim())
  }

  params.set('limit', String(limit))
  params.set('offset', String(offset))

  const response = await apiFetch(
    `${API_BASE_URL}/jobs?${params.toString()}`,
    {
      headers: {
        ...getAuthHeaders(),
      },
    },
  )

  return readJsonResponse(response)
}

export async function fetchJob(jobId) {
  if (!jobId) {
    throw new Error('A job ID is required.')
  }

  const response = await apiFetch(
    `${API_BASE_URL}/jobs/${encodeURIComponent(jobId)}`,
    {
      headers: {
        ...getAuthHeaders(),
      },
    },
  )

  return readJsonResponse(response)
}

export async function fetchJobRecommendations(
  resumeId,
  limit = 10
) {
  if (!resumeId) {
    throw new Error('A resume ID is required for recommendations.')
  }

  const response = await apiFetch(
    `${API_BASE_URL}/recommendations/resumes/${encodeURIComponent(
      resumeId
    )}?limit=${encodeURIComponent(limit)}`,
    {
      headers: {
        ...getAuthHeaders(),
      },
    },
  )

  return readJsonResponse(response)
}

export async function fetchRankedJobs(resumeId, limit = 10) {
  if (!resumeId) {
    throw new Error('A resume ID is required for ranking.')
  }

  const response = await apiFetch(
    `${API_BASE_URL}/matching/resumes/${encodeURIComponent(
      resumeId
    )}/jobs?limit=${encodeURIComponent(limit)}`,
    {
      headers: {
        ...getAuthHeaders(),
      },
    },
  )

  return readJsonResponse(response)
}

export async function fetchMatchExplanation(
  resumeId,
  jobId
) {
  if (!resumeId) {
    throw new Error('A resume ID is required for match explanation.')
  }

  if (!jobId) {
    throw new Error('A job ID is required for match explanation.')
  }

  const response = await apiFetch(
    `${API_BASE_URL}/matching/resumes/${encodeURIComponent(
      resumeId
    )}/jobs/${encodeURIComponent(jobId)}/explanation`,
    {
      headers: {
        ...getAuthHeaders(),
      },
    },
  )

  return readJsonResponse(response)
}

export async function fetchAiJobExplanation(
  resumeId,
  jobId,
  signal
) {
  if (!resumeId) {
    throw new Error('A resume ID is required for AI explanation.')
  }

  if (!jobId) {
    throw new Error('A job ID is required for AI explanation.')
  }

  const response = await apiFetch(
    `${API_BASE_URL}/matching/resumes/${encodeURIComponent(
      resumeId
    )}/jobs/${encodeURIComponent(jobId)}/ai-explanation`,
    {
      signal,
      headers: {
        ...getAuthHeaders(),
      },
    },
  )

  return readJsonResponse(response)
}

export async function jobRequest(path, data, method = 'POST') {
  if (backgroundEnabled && method === 'POST') {
    const plan = path.match(/^\/jobs\/(\d+)\/plan\/resumes\/(\d+)$/)
    const search = path.match(/^\/jobs\/discover\/resumes\/(\d+)$/)
    if (plan) return waitForTask(await submitTask({ kind: 'roadmap', resource: +plan[2], item: +plan[1] }))
    if (search) return waitForTask(await submitTask({ kind: 'discovery', resource: +search[1], options: data }))
  }
  const response = await apiFetch(API_BASE_URL + path, {
    method,
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  return readJsonResponse(response)
}

export async function applications() {
  const id = getStoredUser()?.id
  if (!id) throw new Error('Sign in to track applications.')
  return jobRequest(`/users/${id}/applications`, undefined, 'GET')
}

export async function trackJob(jobId, status, existing) {
  if (existing) {
    return jobRequest(`/applications/${existing.id}/status`, { status }, 'PATCH')
  }
  return jobRequest('/applications', { job_id: jobId, user_id: getStoredUser()?.id, status })
}
