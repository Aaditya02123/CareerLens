import { apiFetch } from './session'
import { getAuthHeaders } from './auth'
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
      'CareerLens could not load the skill-gap analysis.'

    throw new Error(message)
  }

  return body
}

export async function fetchSkillGap(resumeId, jobId) {
  if (!resumeId) {
    throw new Error('A resume ID is required for skill-gap analysis.')
  }

  if (!jobId) {
    throw new Error('A job ID is required for skill-gap analysis.')
  }

  const response = await apiFetch(
    `${API_BASE_URL}/skill-gap/resumes/${encodeURIComponent(
      resumeId,
    )}/jobs/${encodeURIComponent(jobId)}`,
    {
      headers: {
        ...getAuthHeaders(),
      },
    },
  )

  return readJsonResponse(response)
}
