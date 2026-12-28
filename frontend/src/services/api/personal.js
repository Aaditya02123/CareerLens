import { apiFetch, getAuthHeaders } from './session'
import { API_BASE_URL } from './config'

async function personal(path, options = {}) {
  const headers = getAuthHeaders()
  if (!headers) throw new Error('Sign in to manage your data.')
  const response = await apiFetch(API_BASE_URL + '/me/' + path, {
    ...options, headers: { ...headers, ...options.headers },
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.detail || 'Unable to manage your data. Try again.')
  }
  return response
}

export const readAiStatus = async () => (await personal('ai-status')).json()
export const listDocuments = async () => (await personal('documents')).json()
export const readPrivacy = async () => (await personal('privacy')).json()
export const savePrivacy = async choices => (await personal('privacy', {
  method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(choices),
})).json()

export async function replaceDocument(id, file) {
  if (!file || file.size === 0 || file.size > 10 * 1024 * 1024 || !/\.(pdf|docx)$/i.test(file.name)) {
    throw new Error('Choose a PDF or DOCX up to 10 MiB.')
  }
  const body = new FormData()
  body.append('file', file)
  return (await personal('documents/' + id + '/versions', { method: 'POST', body })).json()
}

export const removeDocument = id => personal('documents/' + id, { method: 'DELETE' })

export async function downloadPersonal(file) {
  const response = await personal(file ? 'documents/' + file.id : 'export')
  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = file?.filename || 'careerlens-data.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
