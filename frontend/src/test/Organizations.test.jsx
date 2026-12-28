import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import Organizations from '../components/auth/Organizations'
import { acceptLogin, clearSession } from '../services/api/session'

afterEach(() => {
  cleanup()
  clearSession(false)
  vi.unstubAllGlobals()
})

it('accepts an invitation, scopes submissions and clears the old role when switching', async () => {
  acceptLogin({ user: { id: 4 }, access_token: 'session', session_id: 'sid' })
  let accepted = false
  const a = { id: 1, name: 'College A', role: 'candidate' }
  const b = { id: 2, name: 'College B', role: 'mentor' }
  const invite = { id: 7, organization_id: 1, name: a.name, role: a.role, expires: 2000000000 }
  const review = { id: 12, prompt: 'Explain indexing' }
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    if (url.endsWith('/organizations')) return Response.json({
      memberships: accepted ? [a,b] : [b], invitations: accepted ? [] : [invite],
    })
    if (url.endsWith('/organizations/1/invitations/7/respond')) {
      accepted = JSON.parse(options.body).accept
      return Response.json({ id: 7 })
    }
    if (url.endsWith('/organizations/1/reviews/12/submit')) {
      review.submission = JSON.parse(options.body).text
      return Response.json({ id: 12 })
    }
    const organization = url.endsWith('/1') ? a : b
    return Response.json({ organization, role: organization.role, departments: [], cohorts: [],
      drives: [], reviews: organization === a ? [review] : [] })
  }))
  const user = userEvent.setup()
  render(<Organizations/>)
  await user.click(await screen.findByRole('button', {name:'Accept invitation'}))
  await user.type(await screen.findByRole('textbox', {name:/Answer shared/}), 'My explanation')
  await user.click(screen.getByRole('button', {name:'Submit to mentor'}))
  await screen.findByText('My explanation')
  expect(screen.queryByText('Send invitation')).toBeNull()
  await user.click(screen.getByRole('button', {name:/College B/}))
  await screen.findByText('No assigned reviews.')
  expect(screen.queryByText('My explanation')).toBeNull()
})
