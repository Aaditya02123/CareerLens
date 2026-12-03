import { useEffect, useId, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  Lock,
  Mail,
  User as UserIcon,
  X,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'

export default function AuthPage({ isModal = false, onClose = null, initialMode = null }) {
  const { login, register, authMode: contextAuthMode, setAuthMode: setContextAuthMode } = useAuth()
  const [mode, setMode] = useState(() => initialMode || contextAuthMode || 'login')
  const [showRecoveryHelp, setShowRecoveryHelp] = useState(false)

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState(null)
  const [successMessage, setSuccessMessage] = useState(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const nameInputId = useId()
  const emailInputId = useId()
  const passwordInputId = useId()

  useEffect(() => {
    if (contextAuthMode && !initialMode) {
      setMode(contextAuthMode)
    }
  }, [contextAuthMode, initialMode])

  const handleModeChange = (newMode) => {
    setMode(newMode)
    setShowRecoveryHelp(false)
    setContextAuthMode?.(newMode)
    setError(null)
    setSuccessMessage(null)
  }

  const passwordMetrics = useMemo(() => {
    const hasMinLength = password.length >= 12
    const hasMixedCase = /[a-z]/.test(password) && /[A-Z]/.test(password)
    const hasNumberOrSymbol = /[\d!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)

    let score = 0
    if (password.length > 0) score += 1
    if (hasMinLength) score += 1
    if (hasMixedCase) score += 1
    if (hasNumberOrSymbol) score += 1

    return {
      hasMinLength,
      hasMixedCase,
      hasNumberOrSymbol,
      score,
      label:
        score <= 1
          ? 'Weak'
          : score === 2
            ? 'Fair'
            : score === 3
              ? 'Good'
              : 'Strong',
      color:
        score <= 1
          ? 'bg-[var(--cl-danger)]'
          : score === 2
            ? 'bg-[var(--cl-warning)]'
            : 'bg-[var(--cl-success)]',
      textColor:
        score <= 1
          ? 'text-[var(--cl-danger)]'
          : score === 2
            ? 'text-[var(--cl-warning)]'
            : 'text-[var(--cl-success)]',
    }
  }, [password])

  const handleQuickDemo = (role) => {
    setShowRecoveryHelp(false)
    setError(null)
    setSuccessMessage(null)
    if (role === 'student') {
      setEmail('student@careerlens.dev')
      setName('Aaditya Soni')
      setPassword('CareerLens2026!Student')
    } else {
      setEmail('professional@careerlens.dev')
      setName('Alex Morgan')
      setPassword('CareerLens2026!Pro')
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError(null)
    setSuccessMessage(null)

    if (mode === 'register' && !name.trim()) {
      setError('Please provide your full name.')
      return
    }

    if (!email.trim() || !email.includes('@')) {
      setError('Please provide a valid email address.')
      return
    }

    if (mode === 'register' && password.length < 12) {
      setError('CareerLens requires a secure password of at least 12 characters.')
      return
    }

    if (mode === 'login' && !password) {
      setError('Please enter your password.')
      return
    }

    setIsSubmitting(true)
    try {
      if (mode === 'register') {
        await register(name.trim(), email.trim(), password)
        setSuccessMessage('Account created. Returning to your workspace.')
      } else {
        await login(email.trim(), password)
        setSuccessMessage('Signed in. Returning to your workspace.')
      }
      if (isModal && onClose) {
        window.setTimeout(() => onClose(), 300)
      }
    } catch (err) {
      setError(err?.message || 'Sign-in failed. Please check your email and password.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div
      className={
        isModal
          ? 'relative w-full overflow-hidden rounded-[var(--radius-lg)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-6 shadow-[var(--shadow-soft)] sm:p-7'
          : 'relative mx-auto w-full max-w-lg overflow-hidden rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-6 shadow-[var(--shadow-soft)] sm:p-8'
      }
    >
      {isModal && onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="absolute top-4 right-4 z-10 grid h-8 w-8 place-items-center rounded-full border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] text-[var(--cl-muted)] transition hover:text-[var(--cl-text)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}

      <div className="pr-8">
        <h2
          id={isModal ? 'auth-modal-heading' : undefined}
          className="text-2xl font-semibold tracking-tight text-[var(--cl-text)]"
        >
          {showRecoveryHelp
            ? 'Password recovery'
            : mode === 'login'
              ? 'Sign in to CareerLens'
              : 'Create your account'}
        </h2>
        <p className="mt-1 text-sm text-[var(--cl-muted)]">
          {showRecoveryHelp
            ? 'Recover access to your saved resumes, roadmaps, and mock interviews.'
            : mode === 'login'
              ? 'Save resumes, practice interviews, and track role readiness.'
              : 'Create an account to save your preparation progress.'}
        </p>
      </div>

      {showRecoveryHelp ? (
        <div className="mt-5 space-y-4">
          <div className="rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-4 text-sm text-[var(--cl-text-soft)]">
            <p className="font-medium text-[var(--cl-text)]">
              Self-service email reset is not enabled in this local environment.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-[var(--cl-muted)]">
              If you forgot your password, contact your placement coordinator to reset your
              account, or create a new account to start fresh.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowRecoveryHelp(false)}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] px-4 py-2 text-sm font-medium text-[var(--cl-text)] transition hover:bg-[var(--cl-surface-soft)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to sign in</span>
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('register')}
              className="rounded-[var(--radius-md)] bg-[var(--cl-accent)] px-4 py-2 text-sm font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)]"
            >
              Create new account
            </button>
          </div>
        </div>
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Authentication modes"
            className="relative mt-5 grid grid-cols-2 rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => handleModeChange('login')}
              className={`relative z-10 py-2 text-sm font-medium transition ${
                mode === 'login' ? 'text-[var(--cl-text)]' : 'text-[var(--cl-muted)] hover:text-[var(--cl-text-soft)]'
              }`}
            >
              {mode === 'login' && (
                <motion.div
                  layoutId="auth-tab-pill"
                  className="absolute inset-0 rounded-[calc(var(--radius-md)-2px)] bg-[var(--cl-surface)] shadow-xs"
                  transition={{ duration: 0.18 }}
                />
              )}
              <span className="relative z-10">Sign In</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => handleModeChange('register')}
              className={`relative z-10 py-2 text-sm font-medium transition ${
                mode === 'register' ? 'text-[var(--cl-text)]' : 'text-[var(--cl-muted)] hover:text-[var(--cl-text-soft)]'
              }`}
            >
              {mode === 'register' && (
                <motion.div
                  layoutId="auth-tab-pill"
                  className="absolute inset-0 rounded-[calc(var(--radius-md)-2px)] bg-[var(--cl-surface)] shadow-xs"
                  transition={{ duration: 0.18 }}
                />
              )}
              <span className="relative z-10">Create Account</span>
            </button>
          </div>

          <AnimatePresence mode="wait">
            {error && (
              <motion.div
                key="error-alert"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="mt-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--cl-danger)]/35 bg-[var(--cl-danger-soft)] p-3 text-xs text-[var(--cl-danger)]"
                role="alert"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="leading-snug">{error}</span>
              </motion.div>
            )}

            {successMessage && (
              <motion.div
                key="success-alert"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="mt-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--cl-success)]/35 bg-[var(--cl-success-soft)] p-3 text-xs text-[var(--cl-success)]"
                role="status"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="leading-snug">{successMessage}</span>
              </motion.div>
            )}
          </AnimatePresence>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {mode === 'register' && (
              <div>
                <label
                  htmlFor={nameInputId}
                  className="block text-xs font-medium text-[var(--cl-text-soft)]"
                >
                  Full Name
                </label>
                <div className="relative mt-1">
                  <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[var(--cl-faint)]">
                    <UserIcon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <input
                    id={nameInputId}
                    type="text"
                    autoComplete="name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Aaditya Soni"
                    className="w-full rounded-[var(--radius-md)] border border-[var(--cl-input-border)] bg-[var(--cl-input-bg)] py-2.5 pr-3 pl-9 text-sm text-[var(--cl-text)] placeholder-[var(--cl-faint)] transition focus:border-[var(--cl-accent)] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor={emailInputId}
                className="block text-xs font-medium text-[var(--cl-text-soft)]"
              >
                Email Address
              </label>
              <div className="relative mt-1">
                <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[var(--cl-faint)]">
                  <Mail className="h-4 w-4" aria-hidden="true" />
                </span>
                <input
                  id={emailInputId}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full rounded-[var(--radius-md)] border border-[var(--cl-input-border)] bg-[var(--cl-input-bg)] py-2.5 pr-3 pl-9 text-sm text-[var(--cl-text)] placeholder-[var(--cl-faint)] transition focus:border-[var(--cl-accent)] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={passwordInputId}
                  className="block text-xs font-medium text-[var(--cl-text-soft)]"
                >
                  Password
                </label>
                {mode === 'register' ? (
                  <span className="text-xs text-[var(--cl-muted)]">Min 12 characters</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowRecoveryHelp(true)}
                    className="text-xs font-medium text-[var(--cl-accent)] hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative mt-1">
                <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[var(--cl-faint)]">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                </span>
                <input
                  id={passwordInputId}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'At least 12 characters' : 'Enter your password'}
                  className="w-full rounded-[var(--radius-md)] border border-[var(--cl-input-border)] bg-[var(--cl-input-bg)] py-2.5 pr-10 pl-9 text-sm text-[var(--cl-text)] placeholder-[var(--cl-faint)] transition focus:border-[var(--cl-accent)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-[var(--cl-muted)] transition hover:text-[var(--cl-text)]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {mode === 'register' && password.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--cl-muted)]">Password strength</span>
                  <span className={`font-semibold ${passwordMetrics.textColor}`}>
                    {passwordMetrics.label}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--cl-surface-muted)]">
                  <div
                    className={`h-full transition-all duration-300 ${passwordMetrics.color}`}
                    style={{ width: `${(passwordMetrics.score / 4) * 100}%` }}
                  />
                </div>
                <div className="grid grid-cols-1 gap-1 pt-1 text-xs text-[var(--cl-muted)] sm:grid-cols-2">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2
                      className={`h-3.5 w-3.5 ${
                        passwordMetrics.hasMinLength
                          ? 'text-[var(--cl-success)]'
                          : 'text-[var(--cl-faint)]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className={passwordMetrics.hasMinLength ? 'text-[var(--cl-text)]' : ''}>
                      12+ characters
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2
                      className={`h-3.5 w-3.5 ${
                        passwordMetrics.hasMixedCase
                          ? 'text-[var(--cl-success)]'
                          : 'text-[var(--cl-faint)]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className={passwordMetrics.hasMixedCase ? 'text-[var(--cl-text)]' : ''}>
                      Upper & lower case
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2
                      className={`h-3.5 w-3.5 ${
                        passwordMetrics.hasNumberOrSymbol
                          ? 'text-[var(--cl-success)]'
                          : 'text-[var(--cl-faint)]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className={passwordMetrics.hasNumberOrSymbol ? 'text-[var(--cl-text)]' : ''}>
                      Number or symbol
                    </span>
                  </div>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              data-testid="auth-submit-btn"
              aria-label={mode === 'login' ? 'Submit Sign In' : 'Submit Registration'}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--cl-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)] disabled:opacity-50"
            >
              {isSubmitting ? (
                <span>{mode === 'login' ? 'Signing in...' : 'Creating account...'}</span>
              ) : (
                <>
                  <span>{mode === 'login' ? 'Sign In' : 'Create CareerLens Account'}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          {/* Explore demo separated cleanly below account sign-in */}
          <div className="mt-5 border-t border-[var(--cl-border)] pt-4">
            <p className="text-xs font-medium text-[var(--cl-muted)]">
              Explore demo (fills local sample credentials)
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleQuickDemo('student')}
                className="flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
              >
                <GraduationCap className="h-3.5 w-3.5 text-[var(--cl-accent)]" aria-hidden="true" />
                <span>Student Lens</span>
              </button>
              <button
                type="button"
                onClick={() => handleQuickDemo('professional')}
                className="flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
              >
                <Briefcase className="h-3.5 w-3.5 text-[var(--cl-accent)]" aria-hidden="true" />
                <span>Professional</span>
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
