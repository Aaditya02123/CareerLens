import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { authRequest, loginUser, logout } from '../services/api/auth'
import { restoreSession, snapshot, subscribe } from '../services/api/session'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const session = useSyncExternalStore(subscribe, snapshot)
  const [isLoading, setLoading] = useState(true)
  const [authModalOpen, setOpen] = useState(false)
  const [authMode, setAuthMode] = useState('login')
  useEffect(() => {
    try {
      localStorage.removeItem('careerlens_auth_token')
      localStorage.removeItem('careerlens_auth_user')
    } catch { /* Restricted browser storage. */ }
    let mounted = true
    restoreSession().catch(() => false).finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    if (!session) return
    const check = () => {
      if (!document.hidden) authRequest('me', null, 'GET', true).catch(() => {})
    }
    const timer = setInterval(check, 60000)
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', check)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', check)
    }
  }, [session])

  const openAuthModal = useCallback((mode = 'login') => {
    setAuthMode(mode)
    setOpen(true)
  }, [])
  const closeAuthModal = useCallback(() => setOpen(false), [])
  const login = useCallback(async (email, password) => {
    const user = await loginUser({ email, password })
    setOpen(false)
    return user
  }, [])
  return <AuthContext.Provider value={{
    user: session?.user, isAuthenticated: Boolean(session), isLoading,
    login, logout, authMode, setAuthMode, authModalOpen, openAuthModal, closeAuthModal,
  }}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext) ?? { user: null, isAuthenticated: false, isLoading: false }
}
