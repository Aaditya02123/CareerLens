import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, it, expect, vi } from 'vitest'
import { jobRequest } from '../services/api/jobs'
import JobIntelligenceModel from '../components/jobs/JobIntelligenceModel'
import RoadmapResourceSection from '../components/roadmap/RoadmapResourceSection'

vi.mock('../services/api/jobs', () => ({ jobRequest: vi.fn() }))
vi.mock('../services/api/skillGap', () => ({ fetchSkillGap: async () => ({}) }))
afterEach(cleanup)

it('keeps match facts visible during generation and formats the employer text safely', async () => {
  const user = userEvent.setup()
  const props = {
    job: { id: 14, title: 'Python Developer', company: 'Bosch',
      description: '**Company Description**\n**Bosch** builds software.\n**Job Description**\nBuild **Python** APIs.\n**Qualifications**\nB.E.\n**Additional Information**\n5 years' },
    explanation: { matched_required_skills: ['Python'], missing_required_skills: ['SQL'], evidence: [] },
    onRetryAi: vi.fn(),
  }
  const view = render(<JobIntelligenceModel {...props} aiLoading />)
  expect(screen.getByText(/matches 1 of 2 required skills/)).toBeVisible()
  expect(screen.getByText('Python', { selector: 'strong' })).toBeVisible()
  await user.click(screen.getByText('Read full job description'))
  expect(screen.getByRole('heading', { name: 'Qualifications' })).toBeVisible()
  expect(screen.queryByText(/\*\*/)).toBeNull()
  view.rerender(<JobIntelligenceModel {...props} aiError="timeout" />)
  await user.click(screen.getByText(/AI insight unavailable/))
  expect(props.onRetryAi).toHaveBeenCalledOnce()
  view.rerender(<JobIntelligenceModel {...props} aiExplanation={{ why_it_fits: 'Your Python API project matches.' }} />)
  expect(screen.getByText(/Your Python API project matches/)).toBeVisible()
})

it('opens a learning channel in a separate tab', () => {
  const resource = { id: 'video', resource_type: 'youtube', title: 'Hugging Face', url: 'https://www.youtube.com/@HuggingFace' }
  render(<RoadmapResourceSection isExpanded resourceData={{ resources: [resource] }} />)
  expect(screen.getByRole('link')).toHaveAttribute('href', resource.url)
  expect(screen.getByRole('link')).toHaveAttribute('target', '_blank')
  expect(screen.getByText('YouTube')).toBeVisible()
  expect(screen.getByRole('link').querySelectorAll('svg')).toHaveLength(2)
  expect(screen.getByRole('link')).toHaveAttribute('rel', 'noopener noreferrer')
})


it('summarizes fifteen MongoDB bullets once on demand', async () => {
  const user = userEvent.setup()
  const evidence = Array.from({ length: 15 }, (_, n) => ({
    skill: 'MongoDB', source_type: 'project', excerpt: 'MongoDB bullet ' + n,
  }))
  jobRequest.mockResolvedValue({ MongoDB: 'You used MongoDB in WorkSetu and Plugs.' })
  render(<JobIntelligenceModel job={{ id: 14, title: 'Developer' }} explanation={{ resume_id: 21, evidence }} />)
  const toggle = screen.getByText('Résumé evidence by skill (1)')
  expect(jobRequest).not.toHaveBeenCalled()
  await user.click(toggle)
  expect(await screen.findByText('You used MongoDB in WorkSetu and Plugs.')).toBeVisible()
  expect(screen.queryByText('MongoDB bullet 14')).toBeNull()
  await user.click(toggle)
  await user.click(toggle)
  expect(jobRequest).toHaveBeenCalledTimes(1)
})

it('builds and opens the roadmap and starts practice for the selected job', async () => {
  const user = userEvent.setup()
  const onRoadmap = vi.fn()
  const onPracticeRole = vi.fn()
  const resources = ['official_docs', 'blog', 'article', 'youtube'].map(type => ({
    resource_type: type, title: 'Java ' + type, url: 'https://example.org/' + type,
  }))
  jobRequest.mockResolvedValueOnce({
    blockers: [{ skill: 'Java', priority: 'high', resources }], questions: [], project: 'Build an API',
  })
  render(<JobIntelligenceModel job={{ id: 14, title: 'Developer' }} explanation={{ resume_id: 21 }}
    onRoadmap={onRoadmap} onPracticeRole={onPracticeRole} />)
  await user.click(screen.getByRole('tab', { name: 'Job roadmap' }))
  await user.click(screen.getByRole('button', { name: 'Build and save roadmap' }))
  await user.click(await screen.findByRole('button', { name: 'Open saved roadmap' }))
  expect(onRoadmap).toHaveBeenCalledWith(14)
  for (const label of ['Documentation', 'Blog', 'Article', 'YouTube']) {
    const link = screen.getByText(label).closest('a')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link.querySelectorAll('svg')).toHaveLength(2)
  }
  await user.click(screen.getByRole('button', { name: 'Mock interview for this job' }))
  expect(onPracticeRole).toHaveBeenCalledWith(14)
})
