import { clearSession } from '../services/api/session'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AuthProvider } from '../context/AuthContext'
import AuthPage from '../components/auth/AuthPage'

describe('Authentication UI & Workflows', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 })))
  })

  afterEach(() => {
    cleanup()
    clearSession(false)
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
  })

  it('renders sign-in mode by default with email and password inputs', () => {
    render(
      <AuthProvider>
        <AuthPage initialMode="login" />
      </AuthProvider>,
    )

    expect(screen.getByText('Sign in to CareerLens')).toBeInTheDocument()
    expect(screen.getByLabelText(/Email Address/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/^Password$/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/Full Name/i)).not.toBeInTheDocument()
    expect(screen.getByTestId('auth-submit-btn')).toBeInTheDocument()
  })

  it('switches to create account mode and reveals the full name input and password guidelines', async () => {
    const user = userEvent.setup()
    render(
      <AuthProvider>
        <AuthPage initialMode="login" />
      </AuthProvider>,
    )

    const createAccountTab = screen.getByRole('tab', { name: /Create Account/i })
    await user.click(createAccountTab)

    expect(screen.getByText('Create your account')).toBeInTheDocument()
    expect(screen.getByLabelText(/Full Name/i)).toBeInTheDocument()
    expect(screen.getByText(/Min 12 characters/i)).toBeInTheDocument()
  })

  it('validates password minimum length of 12 characters on registration', async () => {
    const user = userEvent.setup()
    render(
      <AuthProvider>
        <AuthPage initialMode="register" />
      </AuthProvider>,
    )

    const nameInput = screen.getByLabelText(/Full Name/i)
    const emailInput = screen.getByLabelText(/Email Address/i)
    const passwordInput = screen.getByLabelText(/^Password$/i)
    const submitBtn = screen.getByTestId('auth-submit-btn')

    await user.type(nameInput, 'John Doe')
    await user.type(emailInput, 'john@example.com')
    await user.type(passwordInput, 'short')
    await user.click(submitBtn)

    expect(
      screen.getByText(/CareerLens requires a secure password of at least 12 characters/i),
    ).toBeInTheDocument()
  })

  it('toggles password visibility when clicking eye button', async () => {
    const user = userEvent.setup()
    render(
      <AuthProvider>
        <AuthPage initialMode="login" />
      </AuthProvider>,
    )

    const passwordInput = screen.getByLabelText(/^Password$/i)
    expect(passwordInput.type).toBe('password')

    const toggleBtn = screen.getByRole('button', { name: /Show password/i })
    await user.click(toggleBtn)
    expect(passwordInput.type).toBe('text')

    const hideBtn = screen.getByRole('button', { name: /Hide password/i })
    await user.click(hideBtn)
    expect(passwordInput.type).toBe('password')
  })

  it('uses the in-memory session and can revoke another device', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn(async url => {
      if (url.endsWith('/refresh')) return new Response(null, { status: 401 })
      if (url.endsWith('/sessions/other')) return new Response(null, { status: 204 })
      if (url.endsWith('/sessions')) return Response.json([{ id: 'other', device: 'Chrome', created: 100, last_used: 110 }])
      return Response.json({ access_token: 'jwt', session_id: 'one', user: { id: 1, name: 'Student' } })
    }))
    render(<AuthProvider><AuthPage /></AuthProvider>)
    await user.type(screen.getByLabelText(/Email Address/i), 'student@example.com')
    await user.type(screen.getByLabelText(/^Password$/i), 'a long passphrase')
    await user.click(screen.getByTestId('auth-submit-btn'))
    await user.click(await screen.findByText('Revoke'))
    await screen.findByText('Device signed out.')
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/sessions/other'), expect.objectContaining({
      method: 'DELETE', headers: { Authorization: 'Bearer jwt' },
    }))
    expect(localStorage.length).toBe(0)
  })

  it('strips the reset token from browser history and sends it only on submit', async () => {
    window.history.replaceState({}, '', '/account#action=reset&token=private')
    fetch.mockImplementation(async url => url.endsWith('/refresh') ? new Response(null, { status: 401 }) :
      Response.json({ message: 'Password reset.' }))
    const user = userEvent.setup()
    render(<AuthProvider><AuthPage /></AuthProvider>)
    expect(window.location.hash).toBe('')
    await user.type(screen.getByLabelText(/^New password$/i), 'a long new passphrase')
    await user.click(screen.getByTestId('auth-submit-btn'))
    await screen.findByText('Password reset.')
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/reset-password'), expect.objectContaining({
      body: JSON.stringify({ password: 'a long new passphrase', token: 'private' }),
    }))
  })

  it.each([
    ['Create Account', 'register'],
    ['Forgot password?', 'forgot-password'],
    ['Resend verification', 'resend-verification'],
    ['Reactivate account', 'request-reactivation'],
  ])('sends %s to the correct email endpoint', async (button, path) => {
    const user = userEvent.setup()
    fetch.mockImplementation(async url => url.endsWith('/refresh') ? new Response(null, { status: 401 }) :
      Response.json({ message: 'Check your email.' }, { status: 202 }))
    render(<AuthProvider><AuthPage /></AuthProvider>)
    await user.click(screen.getByText(button))
    const fields = { email: 'student@example.org' }
    if (path === 'register') {
      fields.name = 'Test Person'
      fields.password = 'a secure passphrase'
      await user.type(screen.getByLabelText('Full Name'), fields.name)
      await user.type(screen.getByLabelText('Password'), fields.password)
    }
    await user.type(screen.getByLabelText('Email Address'), fields.email)
    await user.click(screen.getByTestId('auth-submit-btn'))
    await screen.findByText('Check your email.')
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/auth/' + path), expect.objectContaining({
      body: expect.any(String), method: 'POST',
    }))
    expect(JSON.parse(fetch.mock.calls.at(-1)[1].body)).toEqual(fields)
    expect(screen.getByText('Sign in to CareerLens')).toBeInTheDocument()
  })

  it('requires explicit confirmation and a password before account deletion', async () => {
    const user = userEvent.setup()
    fetch.mockImplementation(async url => {
      if (url.endsWith('/refresh')) return Response.json({ access_token: 'jwt', user: { id: 1 }, session_id: 's' })
      if (url.endsWith('/sessions')) return Response.json([])
      return new Response(null, { status: 204 })
    })
    render(<AuthProvider><AuthPage /></AuthProvider>)
    await user.click(await screen.findByRole('button', { name: 'Delete account' }))
    await user.type(screen.getByLabelText('Current password'), 'a secure passphrase')
    await user.type(screen.getByLabelText('Confirmation'), 'NO')
    await user.click(screen.getByRole('button', { name: 'Delete account' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Type DELETE')
    expect(fetch.mock.calls.some(([, options]) => options.method === 'DELETE')).toBe(false)
    await user.clear(screen.getByLabelText('Confirmation'))
    await user.type(screen.getByLabelText('Confirmation'), 'DELETE')
    await user.click(screen.getByRole('button', { name: 'Delete account' }))
    await screen.findByText('Account deleted.')
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/auth/account'), expect.objectContaining({
      method: 'DELETE', body: JSON.stringify({ current_password: 'a secure passphrase' }),
    }))
    expect(screen.getByText('Sign in to CareerLens')).toBeInTheDocument()
  })
})
