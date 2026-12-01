import { useEffect, useMemo, useState } from 'react'
import { apiFetch, clearSession, request, requireEmployeeSession } from '../api'

function formatDate(value) {
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

function formatTime(value) {
  return typeof value === 'string' ? value.slice(0, 5) : ''
}

function indexWorkspaces(hierarchy) {
  return new Map((hierarchy || []).flatMap((location) => (
    (location.floors || []).flatMap((floor) => (
      (floor.bays || []).flatMap((bay) => (
        (bay.workspaces || []).map((workspace) => [workspace.id, {
          location: location.name,
          floor: floor.name,
          bay: bay.name,
          name: workspace.name,
          bookingType: workspace.type,
          capacity: workspace.capacity
        }])
      ))
    ))
  )))
}

function normalizeBooking(booking, workspaces) {
  const workspace = workspaces.get(booking.workspace_id)
  return {
    bookingId: booking.id,
    date: booking.booking_date,
    from: formatTime(booking.start_time),
    to: formatTime(booking.end_time),
    status: booking.status,
    workspaceId: booking.workspace_id,
    name: workspace?.name || `Workspace ${booking.workspace_id}`,
    location: workspace?.location,
    floor: workspace?.floor,
    bay: workspace?.bay,
    bookingType: workspace?.bookingType,
    capacity: workspace?.capacity,
    lunch: Boolean(booking.lunch),
    snacks: Boolean(booking.snacks)
  }
}

function isUpcoming(booking, now = new Date()) {
  return booking.status !== 'cancelled' && new Date(`${booking.date}T${booking.to || '23:59'}:00`) >= now
}

export default function MyBookingsPage() {
  const user = requireEmployeeSession()
  const storageKey = user ? `flexdesk_bookings_${user.id}` : null
  const [bookings, setBookings] = useState([])
  const [activeView, setActiveView] = useState('upcoming')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [busyBookingId, setBusyBookingId] = useState(null)
  const [legacyBookingCount, setLegacyBookingCount] = useState(0)
  const [privacyStatus, setPrivacyStatus] = useState('')
  const [privacyBusy, setPrivacyBusy] = useState(false)
  const [preferences, setPreferences] = useState({
    preferred_type: '',
    preferred_location: '',
    preferred_facilities: [],
    quiet_preference: false
  })
  const [locations, setLocations] = useState([])
  const [preferencesLoading, setPreferencesLoading] = useState(true)
  const [preferencesReady, setPreferencesReady] = useState(false)
  const [preferencesBusy, setPreferencesBusy] = useState(false)
  const [preferencesStatus, setPreferencesStatus] = useState('')
  const [passwords, setPasswords] = useState({ current_password: '', new_password: '' })
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [passwordStatus, setPasswordStatus] = useState('')
  const [feedbackReady, setFeedbackReady] = useState(false)
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false)
  const [feedbackDismissed, setFeedbackDismissed] = useState(false)
  const [feedbackBusy, setFeedbackBusy] = useState(false)
  const [feedbackStatus, setFeedbackStatus] = useState('')
  const [feedbackAnswers, setFeedbackAnswers] = useState({
    satisfaction_rating: '',
    ease_rating: '',
    task_completion: '',
    consent: false
  })
  const workspaceTypes = [
    ['desk', 'Desk'],
    ['hot desk', 'Hot desk'],
    ['focus room', 'Focus room'],
    ['meeting room', 'Meeting room'],
    ['collaboration space', 'Collaboration space'],
    ['private workspace', 'Private workspace'],
    ['training room', 'Training room']
  ]

  useEffect(() => {
    if (!storageKey) return
    let active = true

    async function loadBookings() {
      setLoading(true)
      setError('')
      try {
        const [serverBookings, hierarchy] = await Promise.all([
          request('/bookings'),
          request('/locations/hierarchy')
        ])
        if (!Array.isArray(serverBookings) || !Array.isArray(hierarchy)) {
          throw new Error('The server returned invalid booking data.')
        }
        const workspaces = indexWorkspaces(hierarchy)
        if (active) setBookings(serverBookings.map((booking) => normalizeBooking(booking, workspaces)))
      } catch (loadError) {
        if (active) setError(`Could not load your bookings: ${loadError.message}`)
      } finally {
        if (active) setLoading(false)
      }
    }

    try {
      const saved = localStorage.getItem(storageKey)
      const parsed = saved ? JSON.parse(saved) : []
      if (!Array.isArray(parsed)) throw new Error('Saved browser booking data is invalid.')
      setLegacyBookingCount(parsed.length)
    } catch (loadError) {
      setError(`Could not read older browser-saved bookings: ${loadError.message}`)
    }

    loadBookings()
    window.addEventListener('focus', loadBookings)
    return () => {
      active = false
      window.removeEventListener('focus', loadBookings)
    }
  }, [storageKey])

  useEffect(() => {
    let active = true
    Promise.all([request('/preferences'), request('/locations/hierarchy')])
      .then(([saved, hierarchy]) => {
        if (!active) return
        if (!saved || !Array.isArray(hierarchy)) throw new Error('The server returned invalid preference data.')
        setPreferences({
          preferred_type: (saved.preferred_type || '').trim().toLowerCase(),
          preferred_location: saved.preferred_location || '',
          preferred_facilities: (saved.preferred_facilities || '').split(',').map((item) => item.trim()).filter(Boolean),
          quiet_preference: Boolean(saved.quiet_preference)
        })
        setLocations(hierarchy.map((location) => location.name).filter(Boolean))
        setPreferencesReady(true)
      })
      .catch((loadError) => {
        if (active) setPreferencesStatus(`Could not load preferences: ${loadError.message}`)
      })
      .finally(() => {
        if (active) setPreferencesLoading(false)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    request('/feedback/me')
      .then((result) => {
        if (!active) return
        if (typeof result?.submitted !== 'boolean') throw new Error('The server returned invalid feedback status.')
        setFeedbackSubmitted(result.submitted)
        setFeedbackReady(true)
      })
      .catch((feedbackError) => {
        if (active) setFeedbackStatus(`Could not check the survey status: ${feedbackError.message}`)
      })
    return () => { active = false }
  }, [])

  const visible = useMemo(() => bookings.filter((booking) => (
    activeView === 'upcoming' ? isUpcoming(booking) : !isUpcoming(booking)
  )).sort((left, right) => `${left.date}T${left.from}`.localeCompare(`${right.date}T${right.from}`)), [bookings, activeView])

  async function cancelBooking(bookingId) {
    setBusyBookingId(bookingId)
    try {
      await request(`/bookings/${bookingId}`, { method: 'DELETE' })
      setBookings((current) => current.map((booking) => (
        booking.bookingId === bookingId ? { ...booking, status: 'cancelled' } : booking
      )))
      setError('')
    } catch (cancelError) {
      setError(`Could not cancel this booking: ${cancelError.message}`)
    } finally {
      setBusyBookingId(null)
    }
  }

  async function savePreferences(event) {
    event.preventDefault()
    setPreferencesBusy(true)
    setPreferencesStatus('')
    try {
      await request('/preferences', {
        method: 'PUT',
        body: JSON.stringify(preferences)
      })
      setPreferencesStatus('Your workspace preferences have been saved and will be used for recommendations.')
    } catch (saveError) {
      setPreferencesStatus(`Could not save preferences: ${saveError.message}`)
    } finally {
      setPreferencesBusy(false)
    }
  }

  async function changePassword(event) {
    event.preventDefault()
    setPasswordBusy(true)
    setPasswordStatus('')
    try {
      const result = await request('/auth/password/change', {
        method: 'POST',
        body: JSON.stringify(passwords)
      })
      setPasswords({ current_password: '', new_password: '' })
      setPasswordStatus(result.message || 'Password changed successfully.')
    } catch (changeError) {
      setPasswordStatus(`Could not change password: ${changeError.message}`)
    } finally {
      setPasswordBusy(false)
    }
  }

  async function submitFeedback(event) {
    event.preventDefault()
    setFeedbackBusy(true)
    setFeedbackStatus('')
    try {
      const result = await request('/feedback', {
        method: 'POST',
        body: JSON.stringify({
          satisfaction_rating: Number(feedbackAnswers.satisfaction_rating),
          ease_rating: Number(feedbackAnswers.ease_rating),
          task_completion: feedbackAnswers.task_completion,
          consent: feedbackAnswers.consent
        })
      })
      setFeedbackSubmitted(true)
      setFeedbackStatus(result.message || 'Thank you. Your voluntary feedback has been recorded.')
    } catch (feedbackError) {
      setFeedbackStatus(`Could not submit feedback: ${feedbackError.message}`)
    } finally {
      setFeedbackBusy(false)
    }
  }

  async function exportPersonalData() {
    setPrivacyBusy(true)
    setPrivacyStatus('')
    try {
      const response = await apiFetch('/auth/me/export')
      if (!response.ok) throw new Error('Unable to export your data. Please sign in again.')
      const personalData = await response.json()
      const stored = storageKey ? localStorage.getItem(storageKey) : null
      const browserBookings = stored ? JSON.parse(stored) : []
      if (!Array.isArray(browserBookings)) throw new Error('Saved browser booking data is invalid.')
      personalData.browser_saved_bookings = browserBookings
      const exportData = new Blob(
        [JSON.stringify(personalData, null, 2)],
        { type: 'application/json' }
      )
      const downloadUrl = URL.createObjectURL(exportData)
      const link = document.createElement('a')
      link.href = downloadUrl
      link.download = 'flexdesk-personal-data.json'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000)
      setPrivacyStatus('Your personal data export has been downloaded.')
    } catch (exportError) {
      setPrivacyStatus(exportError instanceof Error ? exportError.message : 'Unable to export your data.')
    } finally {
      setPrivacyBusy(false)
    }
  }

  async function deleteAccount() {
    const confirmed = window.confirm(
      'Delete your account and personal details? This cannot be undone. Your booking history will be anonymized and retained for operational records. Local copies on other devices cannot be cleared remotely.'
    )
    if (!confirmed) return
    setPrivacyBusy(true)
    setPrivacyStatus('')
    try {
      const response = await apiFetch('/auth/me', { method: 'DELETE' })
      const result = await response.json()
      if (!response.ok) {
        const detail = typeof result?.detail === 'string' ? result.detail : result?.detail?.message
        throw new Error(detail || 'Unable to delete your account.')
      }
      if (storageKey) localStorage.removeItem(storageKey)
      clearSession()
      window.location.replace('/login.html?deleted=1')
    } catch (deleteError) {
      setPrivacyStatus(deleteError instanceof Error ? deleteError.message : 'Unable to delete your account.')
    } finally {
      setPrivacyBusy(false)
    }
  }

  if (!user) return null

  return (
    <div className="bookings-page">
      <header className="bookings-topbar"><a className="bookings-brand" href="/">FLEXDESK</a><span>Smart Workspace System</span><a className="bookings-home" href="/">← Home</a></header>
      <main className="bookings-main">
        <span className="bookings-eyebrow">YOUR WORKSPACE, ALL IN ONE PLACE</span>
        <h1>My Bookings</h1>
        <p className="bookings-intro">Review upcoming workdays, revisit your booking history, or cancel an upcoming workspace.</p>
        {legacyBookingCount > 0 && <p className="bookings-alert" role="status">
          {legacyBookingCount} older browser-saved {legacyBookingCount === 1 ? 'booking is' : 'bookings are'} not synchronized with your account. They remain available in your personal data export.
        </p>}
        <div className="bookings-tabs" role="tablist" aria-label="Booking views">
          <button type="button" role="tab" aria-selected={activeView === 'upcoming'} onClick={() => setActiveView('upcoming')}>Upcoming</button>
          <button type="button" role="tab" aria-selected={activeView === 'history'} onClick={() => setActiveView('history')}>History</button>
        </div>
        {error && <p className="bookings-alert" role="alert">{error}</p>}
        <section className="booking-list" role="tabpanel" aria-live="polite">
          {loading
            ? <div className="booking-empty"><strong>Loading your bookings…</strong></div>
            : !visible.length
            ? <div className="booking-empty"><strong>{activeView === 'upcoming' ? 'No upcoming bookings' : 'No booking history yet'}</strong>{activeView === 'upcoming' ? 'Once you book a workspace, it will appear here.' : 'Past and cancelled bookings will be collected here.'}</div>
            : visible.map((booking) => {
              const upcoming = isUpcoming(booking)
              const status = booking.status === 'cancelled' ? 'Cancelled' : upcoming ? 'Confirmed' : 'Completed'
              const name = booking.name || booking.id
              const details = [
                ['Location', booking.location], ['Floor', booking.floor], ['Bay', booking.bay],
                ['Booking Type', booking.bookingType || booking.type], ['Desk / Room', name],
                ['Date', formatDate(booking.date)], ['From', booking.from], ['To', booking.to],
                ['Lunch', booking.lunch ? 'Requested' : 'No'], ['Snacks', booking.snacks ? 'Requested' : 'No'],
              ]
              return (
                <article className="booking-card" key={booking.bookingId}>
                  <div className="booking-card-heading"><strong>{name}</strong><span className={`booking-status ${status.toLowerCase()}`}>{status}</span></div>
                  <dl className="booking-details">{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}</dl>
                  {upcoming && <div className="booking-card-actions"><button type="button" disabled={busyBookingId === booking.bookingId} onClick={() => cancelBooking(booking.bookingId)}>{busyBookingId === booking.bookingId ? 'Cancelling…' : 'Cancel booking'}</button></div>}
                </article>
              )
            })}
        </section>
        <section className="preference-controls feedback-controls" aria-labelledby="user-feedback-title">
          <div>
            <span className="bookings-eyebrow">OPTIONAL · ABOUT 1 MINUTE</span>
            <h2 id="user-feedback-title">Share your experience</h2>
            <p>Your feedback is voluntary and will not affect your account or workspace access. We link one response to your account to prevent duplicate submissions, but administrators see aggregate results only. There is no free-text field. You may skip this survey. After submission, you cannot edit or withdraw it separately; deleting your account removes the response.</p>
          </div>
          <div className="feedback-content">
            {!feedbackReady
              ? <p className="preference-status" role="status">{feedbackStatus || 'Checking survey status…'}</p>
              : feedbackSubmitted
                ? <p className="preference-status feedback-thanks" role="status">{feedbackStatus || 'Thank you. Your voluntary feedback has been recorded.'}</p>
                : feedbackDismissed
                  ? <p className="preference-status">Survey skipped for this visit.</p>
                  : <form className="preference-form" onSubmit={submitFeedback}>
                      <label>Overall, how satisfied are you with FLEXDESK?
                        <select required value={feedbackAnswers.satisfaction_rating} onChange={(event) => setFeedbackAnswers((current) => ({ ...current, satisfaction_rating: event.target.value }))}>
                          <option value="">Choose a rating</option>
                          <option value="1">1 — Very dissatisfied</option>
                          <option value="2">2 — Dissatisfied</option>
                          <option value="3">3 — Neither satisfied nor dissatisfied</option>
                          <option value="4">4 — Satisfied</option>
                          <option value="5">5 — Very satisfied</option>
                        </select>
                      </label>
                      <label>How easy was it to complete what you came to do?
                        <select required value={feedbackAnswers.ease_rating} onChange={(event) => setFeedbackAnswers((current) => ({ ...current, ease_rating: event.target.value }))}>
                          <option value="">Choose a rating</option>
                          <option value="1">1 — Very difficult</option>
                          <option value="2">2 — Difficult</option>
                          <option value="3">3 — Neither easy nor difficult</option>
                          <option value="4">4 — Easy</option>
                          <option value="5">5 — Very easy</option>
                        </select>
                      </label>
                      <label>Were you able to complete your intended task?
                        <select required value={feedbackAnswers.task_completion} onChange={(event) => setFeedbackAnswers((current) => ({ ...current, task_completion: event.target.value }))}>
                          <option value="">Choose an answer</option>
                          <option value="yes">Yes</option>
                          <option value="partially">Partially</option>
                          <option value="no">No</option>
                          <option value="not_applicable">I did not have a specific task</option>
                        </select>
                      </label>
                      <label className="preference-check feedback-consent">
                        <input type="checkbox" required checked={feedbackAnswers.consent} onChange={(event) => setFeedbackAnswers((current) => ({ ...current, consent: event.target.checked }))} />
                        I agree to share these answers as voluntary feedback for improving FLEXDESK.
                      </label>
                      <p className="preference-hint">Do not include personal or sensitive information. Responses are retained for up to one year, included in your personal data export, and removed if you delete your account. No study results will be claimed until real responses are collected.</p>
                      <div className="privacy-actions">
                        <button type="submit" disabled={feedbackBusy}>{feedbackBusy ? 'Submitting…' : 'Submit feedback'}</button>
                        <button type="button" disabled={feedbackBusy} onClick={() => setFeedbackDismissed(true)}>Not now</button>
                      </div>
                      {feedbackStatus && <p className="preference-status" role="alert">{feedbackStatus}</p>}
                    </form>}
          </div>
        </section>
        <section className="preference-controls" aria-labelledby="preference-controls-title">
          <div>
            <span className="bookings-eyebrow">PERSONALIZE YOUR SEARCH</span>
            <h2 id="preference-controls-title">Workspace preferences</h2>
            <p>These preferences help rank workspace recommendations. They do not restrict what you can book.</p>
          </div>
          <form className="preference-form" onSubmit={savePreferences}>
            <label>Preferred workspace type
              <select value={preferences.preferred_type} onChange={(event) => setPreferences((current) => ({ ...current, preferred_type: event.target.value }))}>
                <option value="">No preference</option>
                {workspaceTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>Preferred location
              <select value={preferences.preferred_location} onChange={(event) => setPreferences((current) => ({ ...current, preferred_location: event.target.value }))}>
                <option value="">No preference</option>
                {locations.map((location) => <option key={location} value={location}>{location}</option>)}
              </select>
            </label>
            <fieldset>
              <legend>Preferred facilities</legend>
              {['monitor', 'power', 'window', 'quiet'].map((facility) => (
                <label key={facility} className="preference-check">
                  <input
                    type="checkbox"
                    checked={preferences.preferred_facilities.includes(facility)}
                    onChange={(event) => setPreferences((current) => ({
                      ...current,
                      preferred_facilities: event.target.checked
                        ? [...current.preferred_facilities, facility]
                        : current.preferred_facilities.filter((item) => item !== facility)
                    }))}
                  />
                  {facility[0].toUpperCase() + facility.slice(1)}
                </label>
              ))}
            </fieldset>
            <label className="preference-check"><input type="checkbox" checked={preferences.quiet_preference} onChange={(event) => setPreferences((current) => ({ ...current, quiet_preference: event.target.checked }))} /> Prefer a quiet workspace</label>
            <div className="privacy-actions"><button type="submit" disabled={preferencesBusy || preferencesLoading || !preferencesReady}>{preferencesLoading ? 'Loading…' : preferencesBusy ? 'Saving…' : 'Save preferences'}</button></div>
            {preferencesStatus && <p className="preference-status" role="status">{preferencesStatus}</p>}
          </form>
        </section>
        <section className="preference-controls" aria-labelledby="password-change-title">
          <div>
            <span className="bookings-eyebrow">ACCOUNT SECURITY</span>
            <h2 id="password-change-title">Change password</h2>
            <p>Enter your current password and choose a new one. Forgotten passwords still require administrator assistance.</p>
          </div>
          <form className="preference-form password-form" onSubmit={changePassword}>
            <label>Current password
              <input type="password" autoComplete="current-password" required value={passwords.current_password} onChange={(event) => setPasswords((current) => ({ ...current, current_password: event.target.value }))} />
            </label>
            <label>New password
              <input type="password" autoComplete="new-password" minLength={8} required value={passwords.new_password} onChange={(event) => setPasswords((current) => ({ ...current, new_password: event.target.value }))} />
            </label>
            <p className="preference-hint">Use at least 8 characters with uppercase, lowercase, a number, and a special character.</p>
            <div className="privacy-actions"><button type="submit" disabled={passwordBusy}>{passwordBusy ? 'Changing…' : 'Change password'}</button></div>
            {passwordStatus && <p className="preference-status" role="status">{passwordStatus}</p>}
          </form>
        </section>
        <section className="privacy-controls" aria-labelledby="privacy-controls-title">
            <div>
              <span className="bookings-eyebrow">YOUR DATA</span>
              <h2 id="privacy-controls-title">Privacy controls</h2>
              <p>Download a copy of your profile, preferences, bookings and available account history, or request account deletion. Bookings are anonymized and retained.</p>
            </div>
            <div className="privacy-actions">
              <button type="button" disabled={privacyBusy} onClick={exportPersonalData}>Download my data</button>
              <button type="button" className="privacy-delete" disabled={privacyBusy} onClick={deleteAccount}>Delete my account</button>
            </div>
            {privacyStatus && <p className="privacy-status" role="status">{privacyStatus}</p>}
        </section>
      </main>
    </div>
  )
}
