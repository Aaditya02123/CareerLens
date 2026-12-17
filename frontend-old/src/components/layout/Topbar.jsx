import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, LogIn, LogOut, RotateCcw } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'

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
  title,
  description,
  backendStatus,
  onRetryHealth,
  theme = 'dark',
  onToggleTheme,
  onNavigate,
}) {
  const { user, isAuthenticated, logout, openAuthModal } = useAuth()
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const menuRef = useRef(null)

  useEffect(() => {
    function handleClickOutside(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setDropdownOpen(false)
      }
    }
    if (dropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [dropdownOpen])

  const initial = user?.name
    ? user.name.charAt(0).toUpperCase()
    : user?.email
      ? user.email.charAt(0).toUpperCase()
      : 'A'

  return (
    <header className="border-b border-[var(--cl-border)] bg-[var(--cl-bg)]/90 px-4 py-2.5 backdrop-blur-lg transition-colors duration-200 sm:px-6 lg:px-8 lg:py-4">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('Overview')}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-[var(--radius-sm)] border border-[var(--cl-border-strong)] bg-[var(--cl-accent-soft)] text-xs font-semibold text-[var(--cl-accent)] lg:hidden"
              aria-label="Go to CareerLens home"
            >
              CL
            </button>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold tracking-tight text-[var(--cl-text)] sm:text-xl lg:text-2xl">
              {title}
            </h1>
            {description && (
              <p className="hidden truncate text-sm text-[var(--cl-muted)] lg:mt-0.5 lg:block">
                {description}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
          {backendStatus === 'unavailable' && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-full border border-[var(--cl-danger)]/35 bg-[var(--cl-danger-soft)] px-2.5 py-1 text-xs font-medium text-[var(--cl-danger)]"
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
              className="flex items-center gap-1.5 rounded-full border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--cl-text)] transition hover:bg-[var(--cl-surface-soft)]"
            >
              {theme === 'dark' ? (
                <>
                  <SunIcon className="h-4 w-4 text-[var(--cl-accent)]" />
                  <span className="hidden text-xs font-medium text-[var(--cl-text-soft)] sm:inline">
                    Light
                  </span>
                </>
              ) : (
                <>
                  <MoonIcon className="h-4 w-4 text-[var(--cl-accent)]" />
                  <span className="hidden text-xs font-medium text-[var(--cl-text-soft)] sm:inline">
                    Dark
                  </span>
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
                className="flex items-center gap-2 rounded-full border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-1 pr-2.5 text-left transition hover:border-[var(--cl-accent)]"
              >
                <div
                  className="grid h-7 w-7 place-items-center rounded-full bg-[var(--cl-accent)] text-xs font-semibold text-[var(--cl-accent-contrast)]"
                  aria-hidden="true"
                >
                  {initial}
                </div>
                <span className="hidden max-w-28 truncate text-xs font-semibold text-[var(--cl-text)] sm:inline">
                  {user?.name || 'User'}
                </span>
              </button>

              {dropdownOpen && (
                <div
                  className="absolute right-0 z-50 mt-2 w-56 rounded-[var(--radius-md)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-2 shadow-[var(--shadow-soft)]"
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
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        logout()
                        setDropdownOpen(false)
                      }}
                      className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-3 py-2 text-xs font-medium text-[var(--cl-danger)] transition hover:bg-[var(--cl-danger-soft)]"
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
              className="flex items-center gap-1.5 rounded-full bg-[var(--cl-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)]"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign In</span>
            </button>
          )}
        </div>
      </div>
    </header>
  )
}

export default Topbar
