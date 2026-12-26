export const API_BASE_URL = (
  import.meta.env?.VITE_API_BASE_URL ||
  (import.meta.env.DEV && !import.meta.env.TEST && window.location.hostname === 'localhost'
    ? 'http://localhost:8000'
    : 'http://127.0.0.1:8000')
).replace(/\/+$/, '')
