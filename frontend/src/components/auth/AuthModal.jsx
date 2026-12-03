import { useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useAuth } from '../../context/AuthContext'
import AuthPage from './AuthPage'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

function getFocusableElements(container) {
  if (!container) return []
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      element.getAttribute('aria-hidden') !== 'true' &&
      !element.closest('[aria-hidden="true"]'),
  )
}

export default function AuthModal() {
  const { authModalOpen, closeAuthModal, authMode } = useAuth()
  const dialogRef = useRef(null)
  const previousFocusRef = useRef(null)

  useEffect(() => {
    if (!authModalOpen) {
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus()
        previousFocusRef.current = null
      }
      return
    }

    previousFocusRef.current = document.activeElement

    const focusTimer = window.setTimeout(() => {
      const container = dialogRef.current
      if (!container) return
      const preferredInput = container.querySelector('input:not([disabled])')
      if (preferredInput) {
        preferredInput.focus()
        return
      }
      const focusables = getFocusableElements(container)
      focusables[0]?.focus()
    }, 20)

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeAuthModal()
        return
      }

      if (event.key === 'Tab') {
        const container = dialogRef.current
        if (!container) return
        const focusables = getFocusableElements(container)
        if (focusables.length === 0) return

        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        const active = document.activeElement

        if (!container.contains(active)) {
          event.preventDefault()
          ;(event.shiftKey ? last : first).focus()
          return
        }

        if (event.shiftKey && active === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && active === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(focusTimer)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [authModalOpen, closeAuthModal])

  return (
    <AnimatePresence>
      {authModalOpen && (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-heading"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={closeAuthModal}
            className="fixed inset-0 bg-[var(--cl-bg)]/80 backdrop-blur-md"
            aria-hidden="true"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.18 }}
            className="relative z-10 max-h-[92vh] w-full max-w-md overflow-y-auto"
          >
            <AuthPage isModal={true} onClose={closeAuthModal} initialMode={authMode} />
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
