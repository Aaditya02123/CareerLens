import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, it, expect, vi } from 'vitest'
import ResumeWorkspace from '../components/resume/ResumeWorkspace'
import LiveDiscovery from '../components/jobs/LiveDiscovery'
import { careerEvidence, fetchUserResumes, fetchResumeAnalysis } from '../services/api/resumes'
import { applications, jobRequest, trackJob } from '../services/api/jobs'

vi.mock('../context/AuthContext',()=>({useAuth:()=>({user:{id:2}})}))
vi.mock('../services/api/resumes',()=>({careerEvidence:vi.fn(),fetchUserResumes:vi.fn(),fetchResumeAnalysis:vi.fn(),uploadResume:vi.fn()}))
vi.mock('../services/api/jobs',()=>({applications:vi.fn(),jobRequest:vi.fn(),trackJob:vi.fn(),fetchJob:vi.fn()}))
afterEach(()=>{cleanup();vi.restoreAllMocks()})

it('uses the selected older version and saves corrections against its revision', async()=>{
  const user=userEvent.setup()
  const profile={resume_id:1,revision:2,skills:['SQL'],original:['SQL'],notes:{},completed:['Python'],
    title:'Engineer', gaps:['Python'], interviews:{SQL:85},assessments:[],recommendations:[],
    analysis:{structured_resume:{skills:['SQL']},categorized_skills:{skills:[{name:'SQL',category:'Database'}]}}}
  fetchUserResumes.mockResolvedValue([{id:2,original_filename:'other.pdf',created_at:'2026-03-01'},
    {id:1,original_filename:'active.pdf',created_at:'2026-01-01',profile}])
  careerEvidence.mockResolvedValue({...profile,revision:3})
  render(<ResumeWorkspace/>)
  expect(await screen.findByLabelText('Active document')).toHaveValue('1')
  expect(fetchResumeAnalysis).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button',{name:/SQL/}))
  await user.type(screen.getByLabelText('Add missing skill'),'Python')
  await user.click(screen.getByRole('button',{name:'Add'}))
  await user.click(screen.getByRole('button',{name:'Save reviewed skills'}))
  expect(careerEvidence).toHaveBeenCalledWith({resume_id:1,skills:['Python'],revision:2,notes:{}})
})

it('allows withdrawal and explicit removal even without an active document', async()=>{
  const user=userEvent.setup()
  applications.mockResolvedValue([{id:9,job_id:4,status:'applied'}])
  trackJob.mockResolvedValue({})
  render(<LiveDiscovery/>)
  await user.click(screen.getByText('My applications'))
  await user.selectOptions(await screen.findByLabelText('Application status 4'),'withdrawn')
  expect(trackJob).toHaveBeenCalledWith(4,'withdrawn',expect.objectContaining({id:9}))
  vi.spyOn(window,'confirm').mockReturnValue(true)
  await user.click(screen.getByText('Remove'))
  expect(jobRequest).toHaveBeenCalledWith('/applications/9',undefined,'DELETE')
})
