import { useEffect, useRef, useState } from 'react'
import { MoreHorizontal, X } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'

const navigationItems = [
  { label: 'Overview', icon: 'overview', href: '/' },
  { label: 'Resume', icon: 'resume', href: '/resume' },
  { label: 'Jobs', icon: 'jobs', href: '/jobs' },
  { label: 'Roadmap', icon: 'roadmap', href: '/roadmap' },
  { label: 'Interviews', icon: 'interviews', href: '/interviews' },
]

const mobilePrimaryItems = [
  { label: 'Home', section: 'Overview', icon: 'overview' },
  { label: 'Roles', section: 'Jobs', icon: 'jobs' },
  { label: 'Practice', section: 'Interviews', icon: 'interviews' },
]

const mobileMoreItems = [
  { label: 'Resume', section: 'Resume', icon: 'resume' },
  { label: 'Roadmap', section: 'Roadmap', icon: 'roadmap' },
]

function CareerLensMark({ className = 'h-5 w-5' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
    >
      <rect width="28" height="28" rx="8" fill="#0B0B0B" />
      <path
        d="M8.5 18.5L14 8.5L19.5 18.5"
        stroke="#8AE9FF"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M11 15.2L14 10.5L17 15.2"
        stroke="#FFFFFF"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="14" cy="19.5" r="1.5" fill="#8AE9FF" />
    </svg>
  )
}

function NavIcon({ type }) {
  const commonProps = {
    className: 'h-4 w-4',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '1.75',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
  }

  const paths = {
    overview: (
      <>
        <path d="M4 13h6V4H4z" />
        <path d="M14 20h6V4h-6z" />
        <path d="M4 20h6v-3H4z" />
      </>
    ),
    resume: (
      <>
        <path d="M7 3h7l4 4v14H7z" />
        <path d="M14 3v5h5" />
        <path d="M10 12h6" />
        <path d="M10 16h5" />
      </>
    ),
    jobs: (
      <>
        <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
        <path d="M4 8h16v11H4z" />
        <path d="M9 13h6" />
      </>
    ),
    roadmap: (
      <>
        <path d="M5 6h4" />
        <path d="M15 18h4" />
        <path d="M7 6c6 0 4 12 10 12" />
        <path d="M17 6a2 2 0 1 0 0.01 0" />
        <path d="M7 18a2 2 0 1 0 0.01 0" />
      </>
    ),
    interviews: (
      <>
        <path d="M5 6h14v9H8l-3 3z" />
        <path d="M9 10h6" />
        <path d="M9 13h4" />
      </>
    ),
  }

  return <svg {...commonProps}>{paths[type]}</svg>
}

function Sidebar({ activeSection, onNavigate }) {
  const { user, isAuthenticated, openAuthModal } = useAuth()
  const [moreOpen, setMoreOpen] = useState(false)
  const moreRef = useRef(null)

  useEffect(() => {
    if (!moreOpen) return
    const handleOutside = (event) => {
      if (moreRef.current && !moreRef.current.contains(event.target)) {
        setMoreOpen(false)
      }
    }
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setMoreOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    window.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [moreOpen])

  const initial = user?.name
    ? user.name.charAt(0).toUpperCase()
    : user?.email
      ? user.email.charAt(0).toUpperCase()
      : 'CL'

  const isMoreSectionActive =
    activeSection === 'Resume' || activeSection === 'Roadmap'

  return (
    <>
      <aside className="hidden border-r border-[var(--cl-border)] bg-[var(--cl-sidebar)] lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[var(--sidebar-width)] lg:flex-col">
        <div className="px-5 py-6">
          <button
            type="button"
            className="group flex items-center gap-3 text-left"
            onClick={() => onNavigate('Overview')}
            aria-label="Go to CareerLens overview"
          >
            <span className="grid h-9 w-9 place-items-center rounded-xl border border-[var(--cl-border-strong)] bg-[#0B0B0B] shadow-xs transition group-hover:border-[#8AE9FF]">
              <CareerLensMark className="h-7 w-7" />
            </span>
            <span>
              <span className="font-display block text-[1.15rem] leading-tight text-[var(--cl-text)]">
                CareerLens
              </span>
              <span className="block text-[11px] font-medium tracking-wide text-[var(--cl-muted)]">
                Career Intelligence
              </span>
            </span>
          </button>
        </div>

        <nav
          className="cl-scrollbar flex flex-1 flex-col gap-1 px-3.5"
          aria-label="CareerLens sections"
        >
          {navigationItems.map((item) => {
            const isActive = activeSection === item.label

            return (
              <button
                key={item.label}
                type="button"
                onClick={() => onNavigate(item.label)}
                className={[
                  'group flex w-full items-center justify-between rounded-full px-3.5 py-2.5 text-sm font-medium tracking-[-0.015em] transition',
                  isActive
                    ? 'bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)] shadow-xs'
                    : 'text-[var(--cl-muted)] hover:bg-[var(--cl-surface-muted)] hover:text-[var(--cl-text)]',
                ].join(' ')}
                aria-current={isActive ? 'page' : undefined}
              >
                <span className="flex items-center gap-3">
                  <span
                    className={[
                      'grid h-6 w-6 place-items-center rounded-full transition',
                      isActive
                        ? 'text-[#8AE9FF] [data-theme=dark]:text-[#0D0D0D]'
                        : 'text-[var(--cl-faint)] group-hover:text-[var(--cl-text)]',
                    ].join(' ')}
                  >
                    <NavIcon type={item.icon} />
                  </span>
                  <span>{item.label}</span>
                </span>
                {isActive && (
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[#8AE9FF]"
                    aria-hidden="true"
                  />
                )}
              </button>
            )
          })}
        </nav>

        <div className="border-t border-[var(--cl-border)] p-4">
          <div className="rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-3.5 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#0B0B0B] text-xs font-semibold text-[#8AE9FF]">
                {initial}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-[var(--cl-text)]">
                  {isAuthenticated ? user?.name || 'Signed in' : 'Guest mode'}
                </p>
                <p className="truncate text-xs text-[var(--cl-muted)]">
                  {isAuthenticated ? (
                    user?.email
                  ) : (
                    <button
                      type="button"
                      onClick={() => openAuthModal('login')}
                      className="cv6-nav-link font-medium text-[var(--cl-text)]"
                    >
                      Sign in to save
                    </button>
                  )}
                </p>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Compact fixed mobile navigation (< lg) */}
      <nav
        ref={moreRef}
        aria-label="Mobile sections"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--cl-border)] bg-[var(--cl-sidebar)]/95 px-2 py-1.5 backdrop-blur-xl lg:hidden"
      >
        {moreOpen && (
          <div className="mx-auto mb-2 max-w-md rounded-2xl border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-2.5 shadow-[var(--shadow-soft)]">
            <div className="mb-1.5 flex items-center justify-between px-2 py-1">
              <span className="text-xs font-semibold text-[var(--cl-muted)]">
                More sections
              </span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close more sections"
                className="rounded-full p-1 text-[var(--cl-muted)] hover:text-[var(--cl-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {mobileMoreItems.map((item) => {
                const isActive = activeSection === item.section
                return (
                  <button
                    key={item.section}
                    type="button"
                    onClick={() => {
                      setMoreOpen(false)
                      onNavigate(item.section)
                    }}
                    className={[
                      'flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition',
                      isActive
                        ? 'border-transparent bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)]'
                        : 'border-[var(--cl-border)] bg-[var(--cl-surface-soft)] text-[var(--cl-text)]',
                    ].join(' ')}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <NavIcon type={item.icon} />
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="mx-auto grid max-w-md grid-cols-4 gap-1">
          {mobilePrimaryItems.map((item) => {
            const isActive = activeSection === item.section
            return (
              <button
                key={item.section}
                type="button"
                onClick={() => {
                  setMoreOpen(false)
                  onNavigate(item.section)
                }}
                aria-current={isActive ? 'page' : undefined}
                className={[
                  'flex flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1.5 text-xs font-medium transition',
                  isActive
                    ? 'bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)]'
                    : 'text-[var(--cl-muted)] hover:text-[var(--cl-text)]',
                ].join(' ')}
              >
                <NavIcon type={item.icon} />
                <span>{item.label}</span>
              </button>
            )
          })}

          <button
            type="button"
            onClick={() => setMoreOpen((prev) => !prev)}
            aria-expanded={moreOpen}
            className={[
              'flex flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1.5 text-xs font-medium transition',
              isMoreSectionActive || moreOpen
                ? 'bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)]'
                : 'text-[var(--cl-muted)] hover:text-[var(--cl-text)]',
            ].join(' ')}
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            <span>More</span>
          </button>
        </div>
      </nav>
    </>
  )
}

export default Sidebar
