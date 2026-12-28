import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import Placement from '../components/workspace/Placement'
import { organizationRequest } from '../services/api/organizations'

vi.mock('../services/api/organizations', () => ({organizationRequest:vi.fn()}))
afterEach(() => { cleanup();vi.resetAllMocks() })
const space={organization:{id:3},cohorts:[],departments:[],members:[],role:'placement_officer'}

it('previews before confirming and sends the reviewed file unchanged',async()=>{
  const user=userEvent.setup()
  const run=vi.fn().mockResolvedValue({invited:1,queued:true})
  const csv_text='email\na@example.org'
  organizationRequest.mockResolvedValue({confirmation:'review',rows:[{line:2,status:'Ready',email:'a@example.org'}]})
  render(<Placement view="invite" space={space} run={run}/>)
  const file=new File([csv_text],'students.csv',{type:'text/csv'})
  await user.upload(screen.getByLabelText(/Review CSV/),file)
  const confirm=await screen.findByText('Confirm 1 invitations')
  expect(run).not.toHaveBeenCalled()
  await user.click(confirm)
  expect(run).toHaveBeenCalledWith(3,'/3/student-import','POST',{csv_text,confirmation:'review'},expect.any(String))
  await screen.findByText(/Email notifications queued/)
})

it('keeps personal data private when asking for support',async()=>{
  const run=vi.fn()
  render(<Placement view="sharing" space={space} run={run}/>)
  await userEvent.setup().click(screen.getByLabelText('Request mentor support'))
  expect(run.mock.calls[0][3]).toEqual({support_requested:true})
})

it('filters the student directory and does not show assignment controls to mentors',async()=>{
  const user=userEvent.setup()
  const row={id:14,name:'Student Example',assigned:1,submitted:0,assessments:[],share_progress:false}
  organizationRequest.mockImplementation(path=>path.endsWith('/14') ? Promise.resolve(row) :
    Promise.resolve({total:1,counts:{share_progress:0,drives:0,support_requested:0},rows:[row],gaps:[]}))
  render(<Placement space={{...space,role:'mentor'}}/>)
  await user.type(screen.getByLabelText('Student'),'Example')
  await user.click(screen.getByText('Apply filters'))
  await user.click(await screen.findByText(/Student Example/))
  await screen.findByText('Personal activity is private.')
  expect(screen.queryByText('Update mentor')).toBeNull()
  expect(organizationRequest.mock.calls.some(([path])=>path.includes('search=Example'))).toBe(true)
})
