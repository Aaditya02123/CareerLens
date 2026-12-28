import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { AuthProvider, useAuth } from './context/AuthContext'
import { API_BASE_URL } from './services/api/config'
import TaskActivity from './components/layout/TaskActivity'
import { backgroundEnabled } from './services/api/tasks'
import AppShell from './components/layout/AppShell'
import AuthPage from './components/auth/AuthPage'
import Dashboard from './components/dashboard/Dashboard'
import JobsWorkspace from './components/jobs/JobsWorkspace'
import InterviewWorkspace from './components/interview/InterviewWorkspace'
import ResumeWorkspace from './components/resume/ResumeWorkspace'
import RoadmapWorkspace from './components/roadmap/RoadmapWorkspace'

const Workspace = lazy(() => import('./components/workspace/Workspace'))

const SECTION_TO_PATH = {
  Workspace: '/workspace',
  Platform: '/platform',
  Overview: '/',
  Resume: '/resume',
  Jobs: '/jobs',
  Roadmap: '/roadmap',
  Interviews: '/interviews',
  Account: '/account',
}

function pathToSection(pathname = '/') {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase() || '/'
  if (normalized === '/workspace') return 'Workspace'
  if (normalized === '/platform') return 'Platform'
  if (normalized === '/resume') return 'Resume'
  if (normalized === '/jobs' || normalized === '/roles') return 'Jobs'
  if (normalized === '/roadmap') return 'Roadmap'
  if (normalized === '/interviews' || normalized === '/practice') return 'Interviews'
  if (normalized === '/account' || normalized === '/sign-in') return 'Account'
  return 'Overview'
}

function readInitialRouteState() {
  if (typeof window === 'undefined') {
    return { section: 'Overview', jobId: null }
  }
  const section = pathToSection(window.location.pathname)
  const params = new URLSearchParams(window.location.search)
  const rawJob = params.get('job')
  const parsedJob = rawJob && !Number.isNaN(Number(rawJob)) ? Number(rawJob) : null
  return { section, jobId: parsedJob }
}

function AppContent() {
  const { user, isLoading } = useAuth()
  const initialRoute = useMemo(() => readInitialRouteState(), [])
  const [backendStatus, setBackendStatus] = useState('loading')
  const [activeSection, setActiveSection] = useState(initialRoute.section)
  const [selectedJobIdForInterview, setSelectedJobIdForInterview] = useState(initialRoute.jobId)
  const [practiceTopicForInterview, setPracticeTopicForInterview] = useState(null)
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('careerlens-theme')
      if (saved === 'light' || saved === 'dark') {
        return saved
      }
      return 'light'
    } catch {
      return 'light'
    }
  })

  useEffect(() => {
    try {
      document.documentElement.setAttribute('data-theme', theme)
      const metaScheme = document.querySelector('meta[name="color-scheme"]')
      if (metaScheme) {
        metaScheme.setAttribute('content', theme)
      }
      localStorage.setItem('careerlens-theme', theme)
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [theme])

  useEffect(() => {
    const syncStorageTheme = (event) => {
      if (
        event.key === 'careerlens-theme' &&
        (event.newValue === 'light' || event.newValue === 'dark')
      ) {
        setTheme(event.newValue)
      }
    }
    window.addEventListener('storage', syncStorageTheme)
    return () => window.removeEventListener('storage', syncStorageTheme)
  }, [])

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
  }

  const checkBackendHealth = useCallback(() => {
    setBackendStatus('loading')
    fetch(`${API_BASE_URL}/health`)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Request failed with status ${response.status}`)
        }
        return response.json()
      })
      .then((data) => setBackendStatus(data.status || 'healthy'))
      .catch(() => setBackendStatus('unavailable'))
  }, [])

  useEffect(() => {
    checkBackendHealth()
  }, [checkBackendHealth])

  useEffect(() => {
    const handlePopState = (event) => {
      const nextState = event.state || {}
      const nextSection = nextState.section || pathToSection(window.location.pathname)
      setActiveSection(nextSection)

      const params = new URLSearchParams(window.location.search)
      const jobFromUrl = params.get('job')
      const resolvedJob =
        nextState.jobId ?? (jobFromUrl && !Number.isNaN(Number(jobFromUrl)) ? Number(jobFromUrl) : null)
      setSelectedJobIdForInterview(resolvedJob)

      if (typeof nextState.scrollY === 'number') {
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: nextState.scrollY, behavior: 'auto' })
        })
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const navigateTo = useCallback(
    (section, options = {}) => {
      const resolvedSection = SECTION_TO_PATH[section] ? section : 'Overview'
      const nextJobId = options.jobId !== undefined ? options.jobId : null
      setSelectedJobIdForInterview(nextJobId)
      setPracticeTopicForInterview(options.practiceTopic || null)
      setActiveSection(resolvedSection)

      if (typeof window !== 'undefined') {
        try {
          const currentScroll = window.scrollY || 0
          window.history.replaceState(
            {
              ...(window.history.state || {}),
              section: activeSection,
              scrollY: currentScroll,
            },
            '',
            window.location.href,
          )

          const basePath = SECTION_TO_PATH[resolvedSection] || '/'
          const query = nextJobId ? `?job=${encodeURIComponent(nextJobId)}` : ''
          const nextUrl = `${basePath}${query}`

          if (window.location.pathname + window.location.search !== nextUrl) {
            window.history.pushState(
              { section: resolvedSection, jobId: nextJobId, scrollY: 0 },
              '',
              nextUrl,
            )
          }
          window.scrollTo({ top: 0, behavior: 'auto' })
        } catch {
          // Ignore History API errors in restricted test environments
        }
      }
    },
    [activeSection],
  )

  const pageContext = useMemo(() => {
    if (activeSection === 'Workspace' || activeSection === 'Platform') return { title: activeSection }
    if (activeSection === 'Overview') {
      return {
        title: 'Overview',
        description: 'Resume status, target role, and next step.',
      }
    }
    if (activeSection === 'Resume') {
      return {
        title: 'Resume',
        description: 'Upload once, review extracted facts, and edit before matching.',
      }
    }
    if (activeSection === 'Jobs') {
      return {
        title: 'Jobs',
        description: 'Compare role requirements directly against evidence in your resume.',
      }
    }
    if (activeSection === 'Roadmap') {
      return {
        title: 'Roadmap',
        description: 'One priority skill gap at a time.',
      }
    }
    if (activeSection === 'Interviews') {
      return {
        title: 'Interviews',
        description: 'Practice by typing or speaking, then review grounded feedback.',
      }
    }
    return {
      title: 'Account',
      description: 'Manage sign-in, security and access to your workspace.',
    }
  }, [activeSection])

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = `${pageContext.title} | CareerLens`
    }
  }, [pageContext.title])

  return (
    <AppShell
      activeSection={activeSection}
      backendStatus={backendStatus}
      onRetryHealth={checkBackendHealth}
      pageTitle={pageContext.title}
      pageDescription={pageContext.description}
      theme={theme}
      onToggleTheme={toggleTheme}
      onNavigate={navigateTo}
    >
      {user && !['Workspace', 'Platform'].includes(activeSection) && backgroundEnabled && <TaskActivity key={user.id} />}
      {activeSection === 'Overview' ? (
        <Dashboard key={user?.id} onNavigate={navigateTo} />
      ) : isLoading ? (
        <p role="status">Checking your session...</p>
      ) : !user || activeSection === 'Account' ? (
        <AuthPage />
      ) : ['Workspace', 'Platform'].includes(activeSection) ? (
        <Suspense fallback={<p role="status">Opening workspace...</p>}>
          <Workspace key={user.id} user={user} platform={activeSection === 'Platform'} onNavigate={navigateTo}/>
        </Suspense>
      ) : activeSection === 'Resume' ? (
        <ResumeWorkspace onNavigateToRoles={() => navigateTo('Jobs')} />
      ) : activeSection === 'Jobs' ? (
        <JobsWorkspace
          onRoadmap={(jobId) => navigateTo('Roadmap', { jobId })}
          onPracticeRole={(jobId) => navigateTo('Interviews', { jobId })}
        />
      ) : activeSection === 'Roadmap' ? (
        <RoadmapWorkspace
          initialJobId={selectedJobIdForInterview}
          onPracticeRetry={(practiceTopic) =>
            navigateTo('Interviews', { practiceTopic })
          }
        />
      ) : activeSection === 'Interviews' ? (
        <InterviewWorkspace
          defaultTab="take"
          preselectedJobId={selectedJobIdForInterview}
          practiceTopic={practiceTopicForInterview}
        />
      ) : null}
    </AppShell>
  )
}

function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  )
}

export default App
