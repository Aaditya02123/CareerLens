import { taskFetch } from './tasks'
import { apiFetch } from './session'
import { getAuthHeaders } from './auth'
import { API_BASE_URL } from './config'

async function readJsonResponse(response, fallbackMessage) {
  let body = null

  try {
    body = await response.json()
  } catch {
    body = null
  }

  if (!response.ok) {
    throw new Error(body?.detail || fallbackMessage)
  }

  return body
}

function validateSessionId(sessionId) {
  if (!sessionId || !Number.isInteger(Number(sessionId)) || Number(sessionId) < 1) {
    throw new Error('A valid interview session ID is required.')
  }
}

function validateAnswerId(answerId) {
  if (!answerId || !Number.isInteger(Number(answerId)) || Number(answerId) < 1) {
    throw new Error('A valid interview answer ID is required.')
  }
}

export async function fetchInterviewExecutionSession(sessionId) {
  validateSessionId(sessionId)
  const authHeaders = getAuthHeaders()

  const response = authHeaders
    ? await apiFetch(
        `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(sessionId)}`,
        { headers: authHeaders },
      )
    : await apiFetch(
        `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(sessionId)}`,
      )

  return readJsonResponse(
    response,
    'CareerLens could not load the interview session.',
  )
}

export async function fetchInterviewScorecard(sessionId) {
  validateSessionId(sessionId)
  const authHeaders = getAuthHeaders()

  const response = authHeaders
    ? await apiFetch(
        `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(sessionId)}/scorecard`,
        { headers: authHeaders },
      )
    : await apiFetch(
        `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(sessionId)}/scorecard`,
      )

  return readJsonResponse(
    response,
    'CareerLens could not load the interview scorecard.',
  )
}

export async function fetchInterviewAnswerEvaluation(
  sessionId,
  answerId,
) {
  validateSessionId(sessionId)
  validateAnswerId(answerId)
  const authHeaders = getAuthHeaders()

  const response = authHeaders
    ? await apiFetch(
        `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(sessionId)}/answers/${encodeURIComponent(answerId)}/evaluation`,
        { headers: authHeaders },
      )
    : await apiFetch(
        `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(sessionId)}/answers/${encodeURIComponent(answerId)}/evaluation`,
      )

  return readJsonResponse(
    response,
    'CareerLens could not load this answer evaluation.',
  )
}

export async function evaluateInterviewAnswer(sessionId, answerId) {
  validateSessionId(sessionId)
  validateAnswerId(answerId)
  const authHeaders = getAuthHeaders()

  const options = {
    method: 'POST',
    ...(authHeaders ? { headers: authHeaders } : {}),
  }

  const response = await taskFetch({ kind: 'assessment', resource: sessionId, item: answerId },
    `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(
      sessionId,
    )}/answers/${encodeURIComponent(answerId)}/evaluate`,
    options,
  )

  return readJsonResponse(
    response,
    'CareerLens could not evaluate this interview answer.',
  )
}

export async function quickStartResumeInterview(resumeId, config = {}) {
  if (!resumeId) {
    throw new Error('A resume ID is required to start an interview.')
  }
  const authHeaders = getAuthHeaders()

  const options = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(authHeaders || {}),
    },
    body: JSON.stringify({
      target_role: config.target_role || 'Full Stack Engineer',
      interview_type: config.interview_type || 'mixed',
      difficulty: config.difficulty || 'adaptive',
      duration_minutes: config.duration_minutes || 30,
      question_count: config.question_count || 5,
      job_id: config.job_id || null,
      github_repo_urls: config.github_repo_urls,
      github_commits: config.github_commits,
      github_username: config.github_username,
      github_token: config.github_token,
    }),
  }

  const response = await taskFetch({ kind: 'interview', resource: resumeId },
    `${API_BASE_URL}/interview-preparation/resumes/${encodeURIComponent(
      resumeId,
    )}/quick-start`,
    options,
  )

  return readJsonResponse(
    response,
    'CareerLens could not generate the AI interview session for this resume.',
  )
}

export async function fetchResumeInterviewSessions(resumeId) {
  if (!resumeId) {
    return []
  }
  const authHeaders = getAuthHeaders()

  const response = await apiFetch(
    `${API_BASE_URL}/interview-preparation/resumes/${encodeURIComponent(
      resumeId,
    )}/sessions`,
    {
      headers: authHeaders || {},
    },
  )

  return readJsonResponse(
    response,
    'CareerLens could not fetch previous interview sessions.',
  )
}
