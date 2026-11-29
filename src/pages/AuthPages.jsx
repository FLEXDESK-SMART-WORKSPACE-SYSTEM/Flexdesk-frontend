import { useState } from 'react'
import { API } from '../api'

function nextPath() {
  const value = new URLSearchParams(window.location.search).get('next')
  if (!value?.startsWith('/')) return '/'
  try {
    const destination = new URL(value, window.location.origin)
    return destination.origin === window.location.origin
      ? destination.pathname + destination.search + destination.hash
      : '/'
  } catch {
    return '/'
  }
}

function AuthCard({ title, children }) {
  return (
    <main className="auth-card">
      <a className="auth-brand" href="/" aria-label="FLEXDESK home">
        <span className="auth-mark">F</span>
        <span>FLEXDESK<small>SMART WORKSPACE SYSTEM</small></span>
      </a>
      <h1>{title}</h1>
      {children}
    </main>
  )
}

export function LoginPage() {
  const params = new URLSearchParams(window.location.search)
  const [employeeId, setEmployeeId] = useState('')
  const [password, setPassword] = useState('')
  const [adminMode, setAdminMode] = useState(false)
  const [message, setMessage] = useState(
    params.get('created') === '1'
      ? 'Password created. Please sign in.'
      : params.get('updated') === '1'
        ? 'Password updated. Please sign in.'
      : params.get('registered') === '1'
        ? 'Account created. Please sign in.'
      : params.get('error') === 'session'
          ? 'Your session expired. Please sign in again.'
          : params.has('sso_error')
            ? 'Single sign-on could not be completed. Sign in with your employee ID and password.'
            : ''
  )
  const [isSuccess, setIsSuccess] = useState(params.has('created') || params.has('updated') || params.has('registered'))
  const [busy, setBusy] = useState(false)

  function switchToEmployee() {
    setAdminMode(false)
    setEmployeeId('')
    setPassword('')
    setMessage('')
  }

  async function submit(event) {
    event.preventDefault()
    setMessage('')
    setIsSuccess(false)
    setBusy(true)
    try {
      const id = employeeId.trim()
      if (id !== 'admin' && !/^[0-9]{5}$/.test(id)) {
        throw new Error('Enter admin or a 5-digit employee ID.')
      }
      const response = await fetch(`${API}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ employee_id: id, password })
      })
      const data = await response.json()
      if (!response.ok) {
        const detail = typeof data.detail === 'string' ? data.detail : data.detail?.message
        throw new Error(detail || 'Invalid employee ID or password.')
      }
      sessionStorage.setItem('flexdesk_token', data.access_token)
      sessionStorage.setItem('flexdesk_user', JSON.stringify(data.user))
      window.location.replace(data.user.role === 'admin' ? '/admin.html' : nextPath())
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to sign in. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  function enableAdminLogin() {
    setAdminMode(true)
    setEmployeeId('admin')
    setPassword('')
    setMessage('')
  }

  return (
    <div className="auth-page">
      <AuthCard title={adminMode ? 'Administrator sign in' : 'Welcome back'}>
        <p className="auth-intro">{adminMode ? 'Sign in to manage FLEXDESK administration.' : 'Sign in to find and manage your workspace.'}</p>
        <form onSubmit={submit}>
          <label className="auth-label" htmlFor="employeeId">Emp ID</label>
          <input
            id="employeeId"
            className="auth-input"
            value={employeeId}
            onChange={(event) => setEmployeeId(event.target.value)}
            autoComplete="username"
            readOnly={adminMode}
            required
          />
          <label className="auth-label" htmlFor="password">Password</label>
          <input
            id="password"
            className="auth-input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
          <button className="auth-primary" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : adminMode ? 'Sign in as Admin' : 'Sign in'}
          </button>
          {!adminMode && (
            <>
              <p className="auth-link"><a href={`/forgot-password.html${params.get('next') ? `?next=${encodeURIComponent(params.get('next'))}` : ''}`}>Forgot password?</a></p>
              <button className="auth-admin" type="button" onClick={enableAdminLogin}>Login as Admin</button>
              <p className="auth-link"><a href="/signup.html">Create an employee account</a></p>
            </>
          )}
          {adminMode && <button className="auth-secondary" type="button" onClick={switchToEmployee}>Back to employee login</button>}
          <p className={`auth-message${isSuccess ? ' success' : ''}`} role="status" aria-live="polite">{message}</p>
        </form>
      </AuthCard>
    </div>
  )
}

export function SignupPage() {
  const [employeeId, setEmployeeId] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setMessage('')
    setBusy(true)
    try {
      const response = await fetch(`${API}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          employee_id: employeeId.trim(),
          name: name.trim(),
          password
        })
      })
      const data = await response.json()
      if (!response.ok) {
        const detail = typeof data.detail === 'string' ? data.detail : data.detail?.message
        throw new Error(detail || 'Unable to create your account.')
      }
      window.location.replace('/login.html?registered=1')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to create your account. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <AuthCard title="Create employee account">
        <p className="auth-intro">Register with your 5-digit employee ID to get started.</p>
        <form onSubmit={submit}>
          <label className="auth-label" htmlFor="signupEmployeeId">Emp ID</label>
          <input
            id="signupEmployeeId"
            className="auth-input"
            value={employeeId}
            onChange={(event) => setEmployeeId(event.target.value)}
            inputMode="numeric"
            pattern="[0-9]{5}"
            maxLength={5}
            autoComplete="username"
            required
          />
          <label className="auth-label" htmlFor="signupName">Full name</label>
          <input
            id="signupName"
            className="auth-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
            autoComplete="name"
            required
          />
          <label className="auth-label" htmlFor="signupPassword">Password</label>
          <input
            id="signupPassword"
            className="auth-input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={8}
            maxLength={256}
            autoComplete="new-password"
            required
          />
          <p className="auth-requirements">At least 8 characters, including uppercase and lowercase letters, a number, and a special character.</p>
          <button className="auth-primary" type="submit" disabled={busy}>
            {busy ? 'Creating account…' : 'Create account'}
          </button>
          <p className="auth-message" role="status" aria-live="polite">{message}</p>
          <a className="auth-link" href="/login.html">Back to sign in</a>
        </form>
      </AuthCard>
    </div>
  )
}

export function ForgotPasswordPage() {
  const continuation = new URLSearchParams(window.location.search).get('next')
  return (
    <div className="auth-page">
      <AuthCard title="Reset password">
        <p className="auth-intro">For your security, password changes require administrator verification. Please contact your FLEXDESK administrator to reset your password.</p>
        <a className="auth-link" href={`/login.html${continuation ? `?next=${encodeURIComponent(continuation)}` : ''}`}>Back to sign in</a>
      </AuthCard>
    </div>
  )
}
