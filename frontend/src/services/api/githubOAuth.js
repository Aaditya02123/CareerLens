import { apiFetch } from './session'
import { getAuthHeaders } from './auth'
import { API_BASE_URL } from './config'

export async function connectGitHub() {
  const popup = window.open('about:blank', '_blank', 'popup,width=650,height=760')
  if (!popup) throw new Error('Allow popups to connect GitHub.')
  popup.opener = null
  const headers = getAuthHeaders()
  let channel
  let timer
  try {
    const redirect = encodeURIComponent(window.location.origin + '/github-callback.html')
    const response = await apiFetch(API_BASE_URL + '/github/oauth/authorize-url?redirect_uri=' + redirect, { headers })
    if (!response.ok) throw new Error('GitHub sign-in is unavailable for this website.')
    const { authorize_url: url, state } = await response.json()
    const destination = new URL(url)
    if (destination.origin !== 'https://github.com' || destination.pathname !== '/login/oauth/authorize') {
      throw new Error('Invalid GitHub authorization URL.')
    }
    channel = new BroadcastChannel('careerlens-github-' + state)
    const code = await new Promise((resolve, reject) => {
      const deadline = Date.now() + 300000
      timer = setInterval(() => {
        if (popup.closed || Date.now() >= deadline) reject(new Error('GitHub authorization cancelled or expired.'))
      }, 1000)
      channel.onmessage = ({ data }) => {
        if (data?.state !== state) return
        if (data.code) resolve(data.code)
        else reject(new Error('GitHub authorization declined.'))
      }
      popup.location.replace(destination.href)
    })
    const result = await apiFetch(API_BASE_URL + '/github/oauth/callback', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ state, code }),
    })
    if (!result.ok) throw new Error('GitHub authorization failed. Please retry.')
    return result.json()
  } finally {
    clearInterval(timer)
    channel?.close()
    popup.close()
  }
}

export async function disconnectGitHub(connection) {
  const response = await apiFetch(API_BASE_URL + '/github/oauth/disconnect', {
    method: 'POST',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ connection }),
  })
  if (!response.ok) throw new Error('Could not disconnect GitHub. Please retry.')
}

export async function accessibleGitHub(connection, page = 1) {
  const response = await apiFetch(API_BASE_URL + '/github/repositories', {
    method: 'POST',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ connection, page }),
  })
  if (!response.ok) throw new Error('Cannot list repositories. Reconnect or check GitHub permissions.')
  return response.json()
}
