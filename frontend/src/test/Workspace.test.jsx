import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import Workspace from '../components/workspace/Workspace'
import { acceptLogin, clearSession } from '../services/api/session'

afterEach(() => {
  cleanup()
  clearSession(false)
  window.history.replaceState({}, '', '/')
  vi.unstubAllGlobals()
})

function mount(path, home, data) {
  window.history.replaceState({}, '', path)
  acceptLogin({ user:{id:3}, access_token:'session',session_id:'sid' })
  vi.stubGlobal('fetch', vi.fn(async url => Response.json(
    url.endsWith('/organizations') && !url.endsWith('/admin/organizations') ? home : data
  )))
  render(<Workspace user={{id:3,name:'A'}} platform={path === '/platform'}/>)
}

it.each(['/workspace?org=7','/platform'])('denies unauthorized route %s before requesting data', async path => {
  mount(path, { memberships:[{id:7,suspended:true}],invitations:[] })
  await screen.findByRole('alert')
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('limits mentor navigation even with a staff view in the URL', async () => {
  const organization = {id:2,name:'College'}
  mount('/workspace?org=2&view=members',{ memberships:[organization],invitations:[] },
    { organization, role:'mentor', members:[], reviews:[], departments:[], cohorts:[] })
  await screen.findByText('No assigned reviews.')
  expect(screen.queryByText('People')).toBeNull()
  expect(screen.getByRole('combobox',{name:/Switch workspace/})).toHaveValue('/workspace?org=2')
})

it('distinguishes unavailable monitoring from an empty error log', async () => {
  mount('/platform',{platform_admin:true,memberships:[],invitations:[]},[])
  await screen.findByText('No registered institutions.')
  fetch.mockResolvedValueOnce(Response.json({monitor:'unavailable',workers:null,queue:{},errors:[]}))
  await userEvent.setup().click(screen.getByText('Operations'))
  await screen.findByText('Monitoring unavailable.')
  expect(window.location.search).toBe('?view=operations')
})
