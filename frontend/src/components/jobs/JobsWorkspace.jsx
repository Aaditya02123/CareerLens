import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import {
  fetchAiJobExplanation,
  fetchJob,
  fetchJobRecommendations,
  fetchJobs,
  fetchMatchExplanation,
} from '../../services/api/jobs'
import { careerEvidence, fetchUserResumes } from '../../services/api/resumes'

import LiveDiscovery from './LiveDiscovery'
import JobCard from './JobCard'
import JobFilters from './JobFilters'
import JobIntelligenceModel from './JobIntelligenceModel'

function getLatestResume(resumes) {
  if (!Array.isArray(resumes) || resumes.length === 0) {
    return null
  }

  return resumes.find(r=>r.profile) || resumes.toSorted(
    (a, b) =>
      new Date(b.created_at) - new Date(a.created_at)
  )[0]
}

function matchesClientFilters(job, filters) {
  const title = job.title?.toLowerCase() || ''
  const location = job.location?.toLowerCase() || ''
  const source = job.source?.toLowerCase() || ''

  const search = filters.search.trim().toLowerCase()
  const locationQuery =
    filters.location.trim().toLowerCase()
  const sourceQuery =
    filters.source.trim().toLowerCase()

  if (search && !title.includes(search)) {
    return false
  }

  if (
    locationQuery &&
    !location.includes(locationQuery)
  ) {
    return false
  }

  if (
    filters.experienceLevel &&
    job.experience_level?.toLowerCase() !==
      filters.experienceLevel.toLowerCase()
  ) {
    return false
  }

  if (sourceQuery && !source.includes(sourceQuery)) {
    return false
  }

  return true
}

export default function JobsWorkspace({ onPracticeRole, onRoadmap }) {
  const [live, setLive] = useState(false)
  const [jobs, setJobs] = useState([])
  const [recommendations, setRecommendations] =
    useState([])

  const discovery=useRef(null)
  const [opportunities,setOpportunities]=useState([])
  const [resume, setResume] = useState(null)

  const [loading, setLoading] = useState(true)
  const [recommendationsLoading, setRecommendationsLoading] =
    useState(false)

  const [error, setError] = useState('')

  const [filters, setFilters] = useState({
    search: '',
    location: '',
    experienceLevel: '',
    source: '',
  })

  const [selectedJob, setSelectedJob] = useState(null)

  const [matchExplanation, setMatchExplanation] =
    useState(null)
  const [matchExplanationLoading, setMatchExplanationLoading] =
    useState(false)
  const [matchExplanationError, setMatchExplanationError] =
    useState('')

  const [aiExplanation, setAiExplanation] =
    useState(null)
  const [aiExplanationLoading, setAiExplanationLoading] =
    useState(false)
  const [aiExplanationError, setAiExplanationError] =
    useState('')

  const aiRequestIdRef = useRef(0)
  const matchRequestIdRef = useRef(0)

  const loadJobs = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const resumes = await fetchUserResumes()
      const latestResume = getLatestResume(resumes)

      setResume(latestResume)
      setOpportunities((latestResume?.profile || await careerEvidence()).opportunities || [])
      if (!latestResume) setLive(false)

      const jobList = await fetchJobs({
        limit: 50,
      })

      setJobs(jobList)

      if (latestResume?.id) {
        setRecommendationsLoading(true)

        try {
          const recommendationResponse =
            await fetchJobRecommendations(
              latestResume.id,
              10
            )

          const recs = recommendationResponse?.recommendations || []
          setRecommendations(recs)

          // Ensure globally ranked recommendations outside the first 50 catalog
          // page are hydrated instead of being silently dropped.
          const knownIds = new Set(jobList.map((item) => item.id))
          const missingIds = recs
            .map((rec) => rec.job_id)
            .filter((id) => id && !knownIds.has(id))

          if (missingIds.length > 0) {
            const hydrated = await Promise.allSettled(
              missingIds.map((id) => fetchJob(id))
            )
            const extraJobs = hydrated
              .filter((r) => r.status === 'fulfilled' && r.value)
              .map((r) => r.value)
            if (extraJobs.length > 0) {
              setJobs((prev) => {
                const seen = new Set(prev.map((j) => j.id))
                return [...prev, ...extraJobs.filter((j) => !seen.has(j.id))]
              })
            }
          }
        } finally {
          setRecommendationsLoading(false)
        }
      } else {
        setRecommendations([])
      }
    } catch (requestError) {
      setError(
        requestError?.message ||
          'CareerLens could not load job intelligence.'
      )
    } finally {
      setLoading(false)
    }
  }, [])

  const loadAiExplanation = useCallback(
    async (resumeId, jobId, requestId) => {
      setAiExplanationLoading(true)
      setAiExplanationError('')
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 20000)

      try {
        const explanation =
          await fetchAiJobExplanation(
            resumeId,
            jobId,
            controller.signal
          )

        if (requestId !== aiRequestIdRef.current) {
          return
        }

        if (!explanation?.why_it_fits?.trim()) throw new Error()
        setAiExplanation(explanation)
      } catch {
        if (requestId !== aiRequestIdRef.current) {
          return
        }

        setAiExplanationError(
          'AI career insight is temporarily unavailable.'
        )
      } finally {
        clearTimeout(timer)
        if (requestId === aiRequestIdRef.current) {
          setAiExplanationLoading(false)
        }
      }
    },
    []
  )

  // frontend/src/components/jobs/JobsWorkspace.jsx

  const handleSelectJob = (job) => {
    const requestId = ++aiRequestIdRef.current
    const matchRequestId = ++matchRequestIdRef.current

    setSelectedJob(job)

    setMatchExplanation(null)
    setMatchExplanationError('')
    setMatchExplanationLoading(false)

    setAiExplanation(null)
    setAiExplanationError('')
    setAiExplanationLoading(false)

    if (!resume?.id || !job?.id) {
      return
    }

    setMatchExplanationLoading(true)

    void loadAiExplanation(
      resume.id,
      job.id,
      requestId
    )

    fetchMatchExplanation(resume.id, job.id)
      .then((explanation) => {
        if (matchRequestId !== matchRequestIdRef.current) {
          return
        }

        setMatchExplanation(explanation)
      })
      .catch((requestError) => {
        if (matchRequestId !== matchRequestIdRef.current) {
          return
        }

        setMatchExplanationError(
          requestError?.message ||
            'CareerLens could not load match intelligence.'
        )
      })
      .finally(() => {
        if (matchRequestId === matchRequestIdRef.current) {
          setMatchExplanationLoading(false)
        }
      })
  }

  const handleRetryAiExplanation = () => {
    if (!resume?.id || !selectedJob?.id) {
      return
    }

    const requestId = ++aiRequestIdRef.current

    setAiExplanation(null)
    setAiExplanationError('')

    void loadAiExplanation(
      resume.id,
      selectedJob.id,
      requestId
    )
  }

  useEffect(() => {
    loadJobs()
  }, [loadJobs])

  const recommendationByJobId = useMemo(() => {
    return new Map(
      recommendations.map((recommendation) => [
        recommendation.job_id,
        recommendation,
      ])
    )
  }, [recommendations])

  const filteredJobs = useMemo(() => {
    return jobs.filter((job) =>
      matchesClientFilters(job, filters)
    )
  }, [jobs, filters])

  const recommendedJobs = useMemo(() => {
    return recommendations
      .map((recommendation) => {
        const job = jobs.find(
          (item) => item.id === recommendation.job_id
        )

        if (!job) {
          return null
        }

        return {
          job,
          recommendation,
        }
      })
      .filter(Boolean)
      .filter(({ job }) =>
        matchesClientFilters(job, filters)
      )
  }, [recommendations, jobs, filters])

  const handleClearFilters = () => {
    setFilters({
      search: '',
      location: '',
      experienceLevel: '',
      source: '',
    })
  }

  const updateFilter = (key, value) => {
    setFilters((current) => ({
      ...current,
      [key]: value,
    }))
  }

  const recommendationCount =
    recommendedJobs.length

  const hasJobs = filteredJobs.length > 0

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--cl-muted)]">
          {resume ? (
            <span className="rounded-full border border-[var(--cl-border)] bg-[var(--cl-surface)] px-3 py-1">
              Matching résumé:{' '}
              <strong className="font-semibold text-[var(--cl-text)]">
                {resume.original_filename}
              </strong>
            </span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={loadJobs}
          disabled={loading}
          className="rounded-[var(--radius-md)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--cl-text)] transition hover:border-[var(--cl-accent)] disabled:opacity-40"
        >
          {loading ? 'Refreshing...' : 'Refresh roles'}
        </button>
      </div>

      {opportunities.map(d=><a className="account-panel flex flex-wrap justify-between gap-2" href={'/workspace?org='+d.org+'&view=opportunities'} key={d.id}>
        <strong>{d.company} / {d.roles.join(', ')}</strong><span>{d.institution} · Campus opportunity · Due {new Date(d.deadline*1000).toLocaleDateString()}</span>
      </a>)}
      <LiveDiscovery ref={discovery} key={resume?.id} resume={resume} onSelect={handleSelectJob} onActive={setLive} />
      {!live && <>
      <JobFilters
        search={filters.search}
        location={filters.location}
        experienceLevel={filters.experienceLevel}
        source={filters.source}
        resultCount={filteredJobs.length}
        onSearchChange={(value) => updateFilter('search', value)}
        onLocationChange={(value) => updateFilter('location', value)}
        onExperienceChange={(value) => updateFilter('experienceLevel', value)}
        onSourceChange={(value) => updateFilter('source', value)}
        onClear={handleClearFilters}
      />

      {error && (
        <div className="rounded-[var(--radius-md)] border border-[var(--cl-danger)]/35 bg-[var(--cl-danger-soft)] px-4 py-3">
          <p className="text-sm text-[var(--cl-danger)]">{error}</p>

          <button
            type="button"
            onClick={loadJobs}
            className="mt-2 text-xs font-semibold text-[var(--cl-text)] underline underline-offset-4"
          >
            Try again
          </button>
        </div>
      )}

      {!loading && !error && !resume && (
        <div className="rounded-[var(--radius-lg)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface-soft)] p-5">
          <p className="text-sm font-semibold text-[var(--cl-text)]">
            Upload a résumé to compare your evidence against each role.
          </p>
          <p className="mt-1 text-xs text-[var(--cl-muted)]">
            Available jobs appear below; uploading a résumé enables side-by-side requirement evidence.
          </p>
        </div>
      )}

      <div className="space-y-8">
        <div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[var(--cl-text)]">
              Matched for your résumé
            </h2>
            <span className="text-xs text-[var(--cl-muted)]">
              {recommendationsLoading
                ? 'Calculating matches...'
                : `${recommendationCount} matched`}
            </span>
          </div>

          {recommendationsLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((item) => (
                <div
                  key={item}
                  className="h-40 animate-pulse rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface-muted)]"
                />
              ))}
            </div>
          ) : recommendedJobs.length > 0 ? (
            <div className="space-y-3">
              {recommendedJobs.map(({ job, recommendation }, index) => (
                <div
                  key={job.id}
                  className={index >= 4 ? 'cv6-deferred-card' : undefined}
                >
                  <JobCard
                    job={job}
                    onSave={job=>discovery.current.save(job)} onApply={job=>discovery.current.apply(job)}
                    recommendation={recommendation}
                    resumeFilename={resume?.original_filename || ''}
                    onSelect={handleSelectJob}
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-6">
              <p className="text-sm font-medium text-[var(--cl-text)]">
                No personalized matches yet.
              </p>
              <p className="mt-1 text-xs text-[var(--cl-muted)]">
                Upload and analyze a résumé to see tailored matches ranked here.
              </p>
            </div>
          )}
        </div>

        <div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[var(--cl-text)]">
              All opportunities
            </h2>
            <span className="text-xs text-[var(--cl-muted)]">
              {filteredJobs.length} results
            </span>
          </div>

          {!loading && !hasJobs ? (
            <div className="rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-6">
              <p className="text-sm font-medium text-[var(--cl-text)]">
                No jobs match these filters.
              </p>
              <button
                type="button"
                onClick={handleClearFilters}
                className="mt-2 text-xs font-semibold text-[var(--cl-accent)] hover:underline"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredJobs.map((job, index) => (
                <div
                  key={`discovery-${job.id}`}
                  className={index >= 4 ? 'cv6-deferred-card' : undefined}
                >
                  <JobCard
                    job={job}
                    onSave={job=>discovery.current.save(job)} onApply={job=>discovery.current.apply(job)}
                    recommendation={recommendationByJobId.get(job.id)}
                    resumeFilename={resume?.original_filename || ''}
                    onSelect={handleSelectJob}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      </>}
      <JobIntelligenceModel
        key={selectedJob?.id}
        activeResume={resume}
        onRoadmap={onRoadmap}
        job={selectedJob}
        explanation={matchExplanation}
        loading={matchExplanationLoading}
        error={matchExplanationError}
        aiExplanation={aiExplanation}
        aiLoading={aiExplanationLoading}
        aiError={aiExplanationError}
        onRetryAi={handleRetryAiExplanation}
        onPracticeRole={onPracticeRole}
        onClose={() => {
          aiRequestIdRef.current += 1
          matchRequestIdRef.current += 1

          setSelectedJob(null)
          setMatchExplanation(null)
          setMatchExplanationError('')
          setAiExplanation(null)
          setAiExplanationError('')
          setAiExplanationLoading(false)
        }}
      />
    </section>
  )
}
