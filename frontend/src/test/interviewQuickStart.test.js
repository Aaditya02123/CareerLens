import { afterEach, expect, it, vi } from 'vitest'
import { quickStartResumeInterview } from '../services/api/interviewEvaluation'

vi.mock('../services/api/auth', () => ({ getAuthHeaders: () => ({}) }))

afterEach(() => vi.unstubAllGlobals())

it('forwards the selected GitHub source and transient token only in the POST body', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 1 }) })
  vi.stubGlobal('fetch', fetch)
  const source = {
    github_repo_urls: ['https://github.com/example/demo'],
    github_username: 'example',
    github_token: 'temporary-value',
  }
  await quickStartResumeInterview(21, source)
  const [url, options] = fetch.mock.calls[0]
  expect(url).not.toContain(source.github_token)
  expect(options.method).toBe('POST')
  expect(JSON.parse(options.body)).toMatchObject(source)
})
