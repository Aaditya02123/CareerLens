import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { codingRequest } from '../services/api/organizations'
import Coding from '../components/workspace/Coding'

vi.mock('../services/api/organizations', () => ({ codingRequest:vi.fn() }))
vi.mock('../services/api/resumes', () => ({ fetchUserResumes:async () => [] }))
vi.mock('../components/workspace/CodeEditor', () => ({
  default:({value,onChange,readOnly}) => <textarea aria-label="Program" value={value}
    readOnly={readOnly} onChange={event=>onChange(event.target.value)}/>
}))
afterEach(() => { cleanup(); vi.resetAllMocks() })

const item = {id:7, revision:1, title:'Count words', skills:['Strings'], published:true,
  samples:[{stdin:'one',expected:'1',points:1}], languages:['python'], verified:{python:'3.12.0'},
  enabled:['python'], hidden_count:1, hidden_points:1, scoring:'weighted'}
const bank = {questions:[item], runtimes:item.verified}

it('separates previews from confirmed final submissions and displays only the measured result', async () => {
  const user = userEvent.setup()
  const preview = {passed_tests:1,total_tests:1,runtime_ms:5,samples:[{verdict:'Passed',stdout:'1',runtime_ms:5}]}
  const result = {...preview,language:'python',source_code:'print(1)',total_tests:2,score:50}
  codingRequest.mockResolvedValueOnce(bank).mockResolvedValueOnce(preview).mockResolvedValueOnce(result)
    .mockResolvedValueOnce({...bank,questions:[{...item,result}]})
  render(<Coding scope={5}/>)
  await user.click(await screen.findByText('Count words'))
  fireEvent.change(await screen.findByLabelText('Program'),{target:{value:'print(1)'}})
  await user.click(screen.getByText('Run samples'))
  expect(await screen.findByText('Sample results')).toBeInTheDocument()
  await user.click(screen.getByText('Submit solution'))
  expect(codingRequest).toHaveBeenCalledTimes(2)
  await user.click(screen.getByText('Confirm final submission'))
  expect(await screen.findByText(/Correctness.*50/)).toBeInTheDocument()
  expect(screen.getByLabelText('Program')).toHaveAttribute('readonly')
  expect(codingRequest).toHaveBeenNthCalledWith(3,5,'/7/attempt',{action:'submit',language:'python',source_code:'print(1)'})
})

it('keeps publishing and reference execution disabled without a verified runtime', async () => {
  codingRequest.mockResolvedValue({staff:true,runtimes:{},questions:[
    {...item,published:false,hidden:[],solutions:{python:'print(1)'},verified:{},enabled:[]}]})
  render(<Coding scope={5} space={{members:[],cohorts:[]}}/>)
  fireEvent.click(await screen.findByText('Count words'))
  await waitFor(()=>expect(screen.getByText('Verify Python')).toBeDisabled())
  expect(screen.getByText('Approve and publish')).toBeDisabled()
  expect(screen.getByText('Create revision')).toBeEnabled()
})
