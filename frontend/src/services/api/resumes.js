import { taskFetch } from './tasks'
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
      'CareerLens could not complete this resume request.'

    throw Object.assign(new Error(typeof message==='string'?message:'Check your skills and supporting notes.'),{status:response.status})
  }

  return body
}

export async function careerEvidence(change) {
  return readJsonResponse(await apiFetch(API_BASE_URL + '/profile/evidence', {
    method: change ? 'PATCH' : 'GET',
    headers: { ...getAuthHeaders(), 'Content-Type':'application/json' },
    body: change ? JSON.stringify(change) : undefined,
  }))
}

export async function fetchUserResumes(
  userId = null,
) {
  const storedUser = getStoredUser()
  const activeUserId = storedUser?.id || userId
  if (!activeUserId) throw new Error('Please sign in to continue.')

  const authHeaders = getAuthHeaders()
  const response = authHeaders
    ? await apiFetch(
        `${API_BASE_URL}/users/${activeUserId}/resumes?versions=true`,
        {
          headers: authHeaders,
        },
      )
    : await apiFetch(
        `${API_BASE_URL}/users/${activeUserId}/resumes`,
      )

  const list = await readJsonResponse(response)
  if (!authHeaders || !Array.isArray(list) || !list.length) return list
  const profile = await careerEvidence()
  return list.map(r=>r.id===profile.resume_id ? {...r,profile} : r)
    .sort((a,b)=>Number(Boolean(b.profile))-Number(Boolean(a.profile)) || b.id-a.id)
}

export async function fetchResumeAnalysis(storedFilename) {
  if (!storedFilename) {
    throw new Error('A stored resume filename is required.')
  }

  const authHeaders = getAuthHeaders()
  const response = authHeaders
    ? await taskFetch({ kind: 'analysis', filename: storedFilename },
        `${API_BASE_URL}/resume/${encodeURIComponent(
          storedFilename,
        )}/analysis`,
        {
          headers: authHeaders,
        },
      )
    : await apiFetch(
        `${API_BASE_URL}/resume/${encodeURIComponent(
          storedFilename,
        )}/analysis`,
      )

  return readJsonResponse(response)
}

export async function uploadResume(
  file,
  userId = null,
) {
  if (!file) {
    throw new Error('Please select a resume file before uploading.')
  }

  const storedUser = getStoredUser()
  const activeUserId = storedUser?.id || userId
  if (!activeUserId) throw new Error('Please sign in to continue.')

  const formData = new FormData()
  formData.append('file', file)

  const authHeaders = getAuthHeaders()
  const response = await apiFetch(
    `${API_BASE_URL}/resume?user_id=${encodeURIComponent(
      activeUserId,
    )}`,
    {
      method: 'POST',
      headers: {
        ...(authHeaders || {}),
      },
      body: formData,
    },
  )

  return readJsonResponse(response)
}
