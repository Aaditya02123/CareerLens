import { taskFetch } from './tasks'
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
      'CareerLens could not complete this request.'

    throw new Error(message)
  }

  return body
}

export async function recordProctoringEvent(
  sessionId,
  eventType,
  severity = 'medium',
  details = {}
) {
  if (!sessionId) return null

  try {
    const response = await apiFetch(
      `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(
        sessionId
      )}/proctoring-events`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          event_type: eventType,
          severity,
          details,
        }),
      }
    )

    return readJsonResponse(response)
  } catch {
    // Non-blocking telemetry failure should never crash the interview
    return null
  }
}

export async function fetchProctoringSummary(sessionId) {
  if (!sessionId) {
    throw new Error('Interview session ID is required.')
  }

  const response = await apiFetch(
    `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(
      sessionId
    )}/proctoring-summary`,
    {
      headers: {
        ...getAuthHeaders(),
      },
    }
  )

  return readJsonResponse(response)
}

export async function fetchModelAnswerComparison(
  sessionId,
  answerId,
  durationSeconds = null
) {
  if (!sessionId || !answerId) {
    throw new Error('Session ID and Answer ID are required.')
  }

  const query = durationSeconds ? `?duration_seconds=${encodeURIComponent(durationSeconds)}` : ''

  const response = await apiFetch(
    `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(
      sessionId
    )}/answers/${encodeURIComponent(answerId)}/model-answer${query}`,
    {
      method: 'POST',
      headers: {
        ...getAuthHeaders(),
      },
    }
  )

  return readJsonResponse(response)
}

export async function syncInterviewGapsToRoadmap(sessionId) {
  if (!sessionId) {
    throw new Error('Interview session ID is required.')
  }

  const response = await apiFetch(
    `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(
      sessionId
    )}/sync-roadmap`,
    {
      method: 'POST',
      headers: {
        ...getAuthHeaders(),
      },
    }
  )

  return readJsonResponse(response)
}

export async function submitInterviewAnswer(
  sessionId,
  questionId,
  questionOrder,
  answerText,
  audio
) {
  if (!sessionId || !questionId) {
    throw new Error('Session ID and Question ID are required.')
  }

  if (audio) {
    const body = new FormData()
    body.append('audio', audio.recording, 'answer')
    body.append('question_id', String(questionId))
    body.append('notes', audio.notes)
    const response = await apiFetch(
      `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(sessionId)}/answers/audio`,
      { method: 'POST', headers: getAuthHeaders(), body }
    )
    return readJsonResponse(response)
  }

  const response = await apiFetch(
    `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(
      sessionId
    )}/answers`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify({
        session_question_id: questionId,
        question_order: questionOrder,
        answer: answerText,
      }),
    }
  )

  return readJsonResponse(response)
}

export async function checkNetworkLatency() {
  const start = performance.now()
  try {
    const response = await apiFetch(`${API_BASE_URL}/health`, {
      method: 'GET',
      cache: 'no-store',
    })
    if (!response.ok) throw new Error('Health check failed')
    const elapsed = Math.round(performance.now() - start)
    return { success: true, latencyMs: elapsed }
  } catch {
    return { success: false, latencyMs: 999 }
  }
}

export async function requestAdaptiveDecision(sessionId, parentQuestionId) {
  if (!sessionId || !parentQuestionId) return null

  try {
    const response = await apiFetch(
      `${API_BASE_URL}/interview-preparation/sessions/${encodeURIComponent(
        sessionId
      )}/adaptive-decision`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          parent_question_id: parentQuestionId,
        }),
      }
    )
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  }
}

export async function discoverResumeGithubRepos(resumeId, githubUsername = '') {
  if (!resumeId) {
    throw new Error('Resume ID is required.')
  }
  const query = githubUsername?.trim()
    ? `?github_username=${encodeURIComponent(githubUsername.trim())}`
    : ''
  const response = await apiFetch(
    `${API_BASE_URL}/interview-preparation/resumes/${encodeURIComponent(
      resumeId
    )}/github/discover${query}`,
    {
      headers: {
        ...getAuthHeaders(),
      },
    }
  )
  return readJsonResponse(response)
}

export async function analyzeResumeGithubRepos(
  resumeId,
  { repoUrls = [], githubUsername = '', githubToken = '' } = {}
) {
  if (!resumeId) {
    throw new Error('Resume ID is required.')
  }
  const response = await taskFetch({ kind: 'github', resource: resumeId },
    `${API_BASE_URL}/interview-preparation/resumes/${encodeURIComponent(
      resumeId
    )}/github/analyze`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify({
        repo_urls: repoUrls,
        github_username: githubUsername?.trim() || null,
        github_token: githubToken?.trim() || null,
      }),
    }
  )
  return readJsonResponse(response)
}
