import AuthModal from '../auth/AuthModal'
import Sidebar from './Sidebar'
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
  return (
    <div className="min-h-screen bg-[var(--cl-bg)] text-[var(--cl-text)] transition-colors duration-200">
      <div className="flex min-h-screen flex-col lg:flex-row">
        <Sidebar
          activeSection={activeSection}
          onNavigate={onNavigate}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar
            title={pageTitle}
            description={pageDescription}
            backendStatus={backendStatus}
            onRetryHealth={onRetryHealth}
            theme={theme}
            onToggleTheme={onToggleTheme}
            activeSection={activeSection}
            onNavigate={onNavigate}
          />

          <main className="cl-scrollbar flex-1 overflow-x-hidden px-4 py-4 pb-20 sm:px-6 lg:px-8 lg:py-6 lg:pb-8">
            <div className="mx-auto w-full max-w-7xl">{children}</div>
          </main>
        </div>
      </div>
      <AuthModal />
    </div>
  )
}

export default AppShell
