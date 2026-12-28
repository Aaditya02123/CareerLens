import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, LogIn, LogOut, MoreHorizontal, RotateCcw, X } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'

const NAV_ITEMS = [
  { label: 'Overview', section: 'Overview' },
  { label: 'Resume', section: 'Resume' },
  { label: 'Jobs', section: 'Jobs' },
  { label: 'Roadmap', section: 'Roadmap' },
  { label: 'Interviews', section: 'Interviews' },
]

const MOBILE_PRIMARY = [
  { label: 'Home', section: 'Overview' },
  { label: 'Roles', section: 'Jobs' },
  { label: 'Practice', section: 'Interviews' },
]

const MOBILE_MORE = [
  { label: 'Resume', section: 'Resume' },
  { label: 'Roadmap', section: 'Roadmap' },
]

function CareerLensMark({ className = 'h-7 w-7' }) {
  return (
    <svg className={className} viewBox="0 0 28 28" fill="none" aria-hidden="true">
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

function SunIcon({ className }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </svg>
  )
}

function MoonIcon({ className }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  )
}

function Topbar({
  activeSection = 'Overview',
  backendStatus,
  onRetryHealth,
  theme = 'light',
  onToggleTheme,
  onNavigate,
}) {
  const focused = ['Workspace', 'Platform', 'Account'].includes(activeSection)
  const [logoutError, setLogoutError] = useState(false)
  const { user, isAuthenticated, logout, openAuthModal } = useAuth()
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const scrolledRef = useRef(false)
  const menuRef = useRef(null)
  const moreRef = useRef(null)

  useEffect(() => {
    const onScroll = () => {
      const next = window.scrollY > 12
      if (next !== scrolledRef.current) {
        scrolledRef.current = next
        setScrolled(next)
      }
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    function handleClickOutside(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setDropdownOpen(false)
      }
      if (moreRef.current && !moreRef.current.contains(event.target)) {
        setMoreOpen(false)
      }
    }
    if (dropdownOpen || moreOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [dropdownOpen, moreOpen])

  const initial = user?.name
    ? user.name.charAt(0).toUpperCase()
    : user?.email
      ? user.email.charAt(0).toUpperCase()
      : 'A'

  const isMoreSectionActive =
    activeSection === 'Resume' || activeSection === 'Roadmap'

  return (
    <>
      <header
        className={[
          'sticky top-0 z-40 w-full py-3.5 transition-[background-color,border-color,box-shadow] duration-200',
          scrolled
            ? 'border-b border-[var(--cl-border)] bg-[var(--cl-bg)]/95 shadow-[0_6px_24px_-16px_rgba(0,0,0,0.14)] backdrop-blur-xs'
            : 'border-b border-transparent bg-[var(--cl-bg)]',
        ].join(' ')}
      >
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
          {/* Left: Brand Lockup */}
          <button
            type="button"
            onClick={() => onNavigate?.('Overview')}
            aria-label="Go to CareerLens overview"
            className="group flex shrink-0 items-center gap-2.5 text-left"
          >
            <span className="grid h-8 w-8 place-items-center rounded-xl border border-[var(--cl-border-strong)] bg-[#0B0B0B] transition group-hover:border-[#8AE9FF]">
              <CareerLensMark className="h-6 w-6" />
            </span>
            <span className="font-display text-xl leading-none text-[var(--cl-text)]">
              CareerLens
            </span>
          </button>

          {/* Center: Horizontal Navigation Links */}
          <nav
            aria-label="CareerLens sections"
            className="hidden items-center gap-7 lg:flex"
          >
            {isAuthenticated && <a className="cv6-nav-link py-1 text-sm font-medium" href="/workspace">Workspace</a>}
            {(!focused ? NAV_ITEMS : NAV_ITEMS.slice(0, 1)).map((item) => {
              const isActive = activeSection === item.section
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onNavigate?.(item.section)}
                  aria-current={isActive ? 'page' : undefined}
                  className={[
                    'cv6-nav-link py-1 text-sm font-medium transition-colors',
                    isActive
                      ? 'text-[var(--cl-text)]'
                      : 'text-[var(--cl-muted)] hover:text-[var(--cl-text)]',
                  ].join(' ')}
                >
                  {item.label}
                </button>
              )
            })}
          </nav>

          {/* Right: Status, Theme, Auth Pill */}
          <div className="flex shrink-0 items-center gap-2.5">
            {backendStatus === 'unavailable' && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-full border border-[var(--cl-danger)]/35 bg-[var(--cl-danger-soft)] px-3 py-1 text-xs font-medium text-[var(--cl-danger)]"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Backend offline</span>
                {onRetryHealth && (
                  <button
                    type="button"
                    onClick={onRetryHealth}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--cl-danger)]/35 bg-[var(--cl-surface)] px-2 py-0.5 text-xs font-semibold text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            )}

            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                className="cv6-btn cv6-btn--light px-3.5 py-2 text-xs"
              >
                {theme === 'dark' ? (
                  <>
                    <SunIcon className="h-3.5 w-3.5 text-[#8AE9FF]" />
                    <span className="hidden sm:inline">Light</span>
                  </>
                ) : (
                  <>
                    <MoonIcon className="h-3.5 w-3.5 text-[var(--cl-text)]" />
                    <span className="hidden sm:inline">Dark</span>
                  </>
                )}
              </button>
            )}

            {isAuthenticated ? (
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setDropdownOpen(!dropdownOpen)}
                  aria-expanded={dropdownOpen}
                  aria-haspopup="true"
                  aria-label={`User menu for ${user?.name || user?.email}`}
                  className="flex items-center gap-2 rounded-full border border-[var(--cl-border)] bg-[var(--cl-surface)] p-1 pr-3 text-left transition hover:border-[var(--cl-border-strong)]"
                >
                  <div
                    className="grid h-7 w-7 place-items-center rounded-full bg-[#0B0B0B] text-xs font-semibold text-[#8AE9FF]"
                    aria-hidden="true"
                  >
                    {initial}
                  </div>
                  <span className="hidden max-w-28 truncate text-xs font-medium text-[var(--cl-text)] sm:inline">
                    {user?.name || 'User'}
                  </span>
                </button>

                {dropdownOpen && (
                  <div
                    className="absolute right-0 z-50 mt-2 w-56 rounded-2xl border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-2 shadow-[var(--shadow-soft)]"
                    role="menu"
                  >
                    <div className="border-b border-[var(--cl-border)] px-3 py-2">
                      <p className="truncate text-xs font-semibold text-[var(--cl-text)]">
                        {user?.name || 'User'}
                      </p>
                      <p className="truncate text-xs text-[var(--cl-muted)]">
                        {user?.email}
                      </p>
                    </div>

                    <div className="pt-1">
                      <a role="menuitem" href="/workspace" className="flex rounded-xl p-3 text-sm hover:bg-[var(--cl-surface-soft)]">Workspaces</a>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setDropdownOpen(false)
                          onNavigate?.('Account')
                        }}
                        className="flex w-full rounded-xl px-3 py-3 text-sm hover:bg-[var(--cl-surface-soft)]"
                      >Account &amp; privacy</button>
                      {logoutError && <p role="alert" className="px-3 text-xs">Sign out failed. Please retry.</p>}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={async () => {
                          setLogoutError(false)
                          try {
                            await logout()
                            setDropdownOpen(false)
                          } catch {
                            setLogoutError(true)
                          }
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--cl-danger)] transition hover:bg-[var(--cl-danger-soft)]"
                      >
                        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="cv6-btn cv6-btn--dark px-4 py-2 text-xs"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
        {isAuthenticated && !focused && <a className="block py-2 text-center text-sm font-medium lg:hidden" href="/workspace">Switch workspace</a>}
      </header>

      {/* Mobile Floating Dock (< lg) */}
      {!focused && <nav
        ref={moreRef}
        aria-label="Mobile sections"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--cl-border)] bg-[var(--cl-bg)]/95 px-3 py-2 backdrop-blur-xs lg:hidden"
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
              {MOBILE_MORE.map((item) => {
                const isActive = activeSection === item.section
                return (
                  <button
                    key={item.section}
                    type="button"
                    onClick={() => {
                      setMoreOpen(false)
                      onNavigate?.(item.section)
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    className={[
                      'rounded-full border px-3.5 py-2 text-xs font-medium transition',
                      isActive
                        ? 'border-transparent bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)]'
                        : 'border-[var(--cl-border)] bg-[var(--cl-surface-soft)] text-[var(--cl-text)]',
                    ].join(' ')}
                  >
                    {item.label}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="mx-auto grid max-w-md grid-cols-4 gap-1.5">
          {MOBILE_PRIMARY.map((item) => {
            const isActive = activeSection === item.section
            return (
              <button
                key={item.section}
                type="button"
                onClick={() => {
                  setMoreOpen(false)
                  onNavigate?.(item.section)
                }}
                aria-current={isActive ? 'page' : undefined}
                className={[
                  'rounded-full px-2 py-2 text-xs font-medium transition',
                  isActive
                    ? 'bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)]'
                    : 'text-[var(--cl-muted)] hover:text-[var(--cl-text)]',
                ].join(' ')}
              >
                {item.label}
              </button>
            )
          })}

          <button
            type="button"
            onClick={() => setMoreOpen((prev) => !prev)}
            aria-expanded={moreOpen}
            className={[
              'inline-flex items-center justify-center gap-1 rounded-full px-2 py-2 text-xs font-medium transition',
              isMoreSectionActive || moreOpen
                ? 'bg-[var(--cl-accent)] text-[var(--cl-accent-contrast)]'
                : 'text-[var(--cl-muted)] hover:text-[var(--cl-text)]',
            ].join(' ')}
          >
            <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>More</span>
          </button>
        </div>
      </nav>}
    </>
  )
}

export default Topbar
