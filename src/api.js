const localHostname = typeof window !== 'undefined' ? window.location.hostname : '127.0.0.1'
const localProtocol = typeof window !== 'undefined' ? window.location.protocol : 'http:'
const defaultApi = ['localhost', '127.0.0.1'].includes(localHostname)
  ? `${localProtocol}//${localHostname}:8002/api/v1`
  : '/api/v1'

export const API = import.meta.env.VITE_API_URL || defaultApi

async function send(path, options, token) {
  return fetch(`${API}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    }
  })
}

export async function apiFetch(path, options = {}) {
  let token = sessionStorage.getItem('flexdesk_token')
  let response = await send(path, options, token)
  if (response.status === 401 && token && path !== '/auth/refresh') {
    const refreshed = await fetch(`${API}/auth/refresh`, {
      method: 'POST',
      credentials: 'include'
    })
    if (refreshed.ok) {
      const session = await refreshed.json()
      token = session.access_token
      sessionStorage.setItem('flexdesk_token', token)
      response = await send(path, options, token)
    } else {
      clearSession()
    }
  }
  return response
}

export async function request(path, options = {}) {
  const response = await apiFetch(path, options)
  const text = await response.text()
  let data = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      throw new Error('The server returned an invalid response.')
    }
  }
  if (!response.ok) {
    const detail = typeof data?.detail === 'string' ? data.detail : data?.detail?.message
    throw new Error(detail || data?.message || 'Request failed')
  }
  return data
}

export function clearSession() {
  sessionStorage.removeItem('flexdesk_token')
  sessionStorage.removeItem('flexdesk_user')
}

export async function logout() {
  try {
    if (sessionStorage.getItem('flexdesk_token')) {
      await request('/auth/logout', { method: 'POST' })
    }
  } finally {
    clearSession()
    window.location.replace('/login.html')
  }
}

export function requireEmployeeSession() {
  const user = JSON.parse(sessionStorage.getItem('flexdesk_user') || 'null')
  if (!sessionStorage.getItem('flexdesk_token') || user?.id == null) {
    window.location.replace('/login.html')
    return null
  }
  if (user.role === 'admin') {
    window.location.replace('/admin.html')
    return null
  }
  return user
}
