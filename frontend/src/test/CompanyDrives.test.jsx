import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import CompanyDrives from '../components/workspace/CompanyDrives'
import { organizationRequest as request } from '../services/api/organizations'

vi.mock('../services/api/organizations',()=>({organizationRequest:vi.fn()}))
afterEach(()=>{cleanup();vi.resetAllMocks()})
const space={organization:{id:3},role:'placement_officer',cohorts:[{name:'Engineering',id:7,batch:'2027'}]}
const spec={description:'Engineer using SQL',roles:['Engineer'],skills:['SQL'],topics:['Joins'],
  framework:'Round one',eligibility:'Final year',attempts:2,questions:[{prompt:'Database?',options:['SQL','Python']}]}
const row={company:'Example',id:4,active:true,roles:spec.roles,deadline:1900000000}

it('requires a reviewed template and cohort after document extraction',async()=>{
  const user=userEvent.setup()
  request.mockResolvedValueOnce([]).mockResolvedValueOnce(spec).mockRejectedValueOnce(new Error('Deadline passed'))
  render(<CompanyDrives space={space}/>)
  await user.click(await screen.findByText('New company drive'))
  await user.type(screen.getByLabelText(/Paste/),spec.description)
  await user.click(screen.getByText('Analyze requirements'))
  await user.type(await screen.findByLabelText('Company'),'Example')
  await user.type(screen.getByLabelText(/Preparation deadline/),'2030-01-01T12:00')
  await user.click(screen.getByText('Add batch 2027'))
  await user.type(screen.getByLabelText('Question 1'),'Choose')
  for (const n of [1,2,3,4]) await user.type(screen.getByLabelText('Choice '+n),String(n))
  await user.click(screen.getByText('Publish drive'))
  expect(request).toHaveBeenCalledTimes(2)
  await user.click(screen.getByLabelText(/I reviewed/))
  await user.click(screen.getByText('Publish drive'))
  await screen.findByText('Deadline passed')
  expect(request).toHaveBeenLastCalledWith('/3/campaigns','POST',expect.objectContaining({approved:true,cohort_ids:[7],skills:['SQL']}))
})

it('opens assigned practice and shows only returned scores', async()=>{
  const user=userEvent.setup(), navigate=vi.fn()
  const student={attempts:[],interviews:[],completed:0,total:1,roadmap:[],practice_roles:['Engineer [Drive 4]']}
  const drive={...row,requirements:spec,students:[student]}
  request.mockResolvedValueOnce([row]).mockResolvedValueOnce(drive).mockResolvedValueOnce({id:4})
    .mockResolvedValueOnce({...drive,students:[{...student,attempts:[{score:0}]}]})
  render(<CompanyDrives space={{...space,role:'candidate'}} onNavigate={navigate}/>)
  await user.click(await screen.findByText('Example'))
  await user.click(await screen.findByText(/Practice interview/))
  expect(navigate).toHaveBeenCalledWith('Interviews',{practiceTopic:{skill:'Engineer [Drive 4]'}})
  await user.selectOptions(screen.getByLabelText(/Database/),'1')
  await user.click(screen.getByText('Submit attempt 1'))
  expect(request).toHaveBeenCalledWith('/3/campaigns/4','POST',{action:'submit',attempt:1,answers:[1]})
  await screen.findByText('0%')
  expect(screen.queryByText('Record company decision')).toBeNull()
})
