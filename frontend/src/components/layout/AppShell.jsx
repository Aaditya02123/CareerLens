import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import AuthModal from '../auth/AuthModal'
import EditorialFooter from '../editorial/EditorialFooter'
import Topbar from './Topbar'

function AppShell({
  activeSection,
  backendStatus,
  onRetryHealth,
  pageTitle,
  pageDescription,
  theme,
  onToggleTheme,
  onNavigate,
  children,
}) {
  const compact = ['Workspace', 'Platform', 'Account'].includes(activeSection)
  const reduce = useReducedMotion()
  const isOverview = activeSection === 'Overview'

  return (
    <div className="min-h-screen bg-[#0B0B0B] text-[var(--cl-text)]">
      {/* Main Editorial Surface with Curved Bottom Overlap */}
      <div className="relative z-10 flex min-h-screen flex-col rounded-b-[32px] border-b border-white/10 bg-[var(--cl-bg)] sm:rounded-b-[44px]">
        <Topbar
          activeSection={activeSection}
          backendStatus={backendStatus}
          onRetryHealth={onRetryHealth}
          theme={theme}
          onToggleTheme={onToggleTheme}
          onNavigate={onNavigate}
        />

        <main className="cl-scrollbar flex-1 overflow-x-clip px-4 pt-4 pb-24 sm:px-6 lg:px-8 lg:pt-8 lg:pb-16">
          <div className="mx-auto w-full max-w-7xl">
            {compact && activeSection !== 'Account' ? <h1 className="sr-only">{pageTitle}</h1> : isOverview ? (
              <h1 className="sr-only">{pageTitle}</h1>
            ) : (
              <div className="mb-8 border-b border-[var(--cl-border)] pb-6">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--cl-muted)]">
                  CareerLens Workspace
                </p>
                <h1 className="font-display mt-1.5 text-3xl leading-tight text-[var(--cl-text)] sm:text-4xl">
                  {pageTitle}
                </h1>
                {pageDescription && (
                  <p className="mt-2 max-w-2xl text-sm text-[var(--cl-muted)] sm:text-base">
                    {pageDescription}
                  </p>
                )}
              </div>
            )}

            <AnimatePresence mode="wait">
              <motion.div
                key={activeSection}
                initial={reduce ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? {} : { opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      {!compact && activeSection !== 'Interviews' && <EditorialFooter onNavigate={onNavigate} />}
      <AuthModal />
    </div>
  )
}

export default AppShell
