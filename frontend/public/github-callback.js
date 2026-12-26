const params = new URLSearchParams(window.location.search)
window.history.replaceState(null, '', window.location.pathname)
const state = params.get('state')
if (state && /^[a-zA-Z0-9_-]{32,128}$/.test(state)) {
  const channel = new BroadcastChannel('careerlens-github-' + state)
  channel.postMessage({ state, code: params.get('code') })
  channel.close()
  window.close()
}
