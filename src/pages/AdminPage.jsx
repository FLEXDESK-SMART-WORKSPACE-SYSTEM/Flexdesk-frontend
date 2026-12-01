import { useEffect, useState } from 'react'
import { apiFetch, clearSession, logout } from '../api'

const pageSize = 50

const views = {
  employees: {
    columns: [['employee_id', 'Emp ID'], ['name', 'Name'], ['role', 'Role'], ['created_at', 'Created']],
    filters: ['employee_id']
  },
  bookings: {
    columns: [['employee_id', 'Emp ID'], ['location', 'Location'], ['floor', 'Floor'], ['bay', 'Bay'], ['booking_type', 'Booking Type'], ['workspace', 'Desk or Room'], ['date', 'Date'], ['from', 'From'], ['to', 'To'], ['lunch', 'Lunch'], ['snacks', 'Snacks'], ['status', 'Status']],
    filters: ['employee_id', 'location', 'floor', 'date', 'status']
  },
  'login-history': {
    columns: [['employee_id', 'Emp ID'], ['event', 'Event'], ['created_at', 'Date and Time']],
    filters: ['employee_id', 'date', 'status']
  },
  workspaces: {
    columns: [['location', 'Location'], ['floor', 'Floor'], ['bay', 'Bay'], ['bay_type', 'Bay Type'], ['workspace', 'Desk or Room'], ['workspace_type', 'Type'], ['capacity', 'Capacity'], ['status', 'Status']],
    filters: ['location', 'floor']
  },
  demand: {
    columns: [['workspace_type', 'Workspace Type'], ['inventory', 'Inventory'], ['historical_bookings', '30-Day Bookings'], ['recent_7_day_bookings', 'Recent 7 Days'], ['daily_average', 'Daily Average'], ['predicted_demand', 'Predicted Demand'], ['trend_percent', 'Trend'], ['utilisation_percent', '7-Day Booking Rate'], ['demand_level', 'Demand Level'], ['history_volume', 'History Volume'], ['forecast_from', 'Forecast From'], ['forecast_to', 'Forecast To']],
    filters: ['location', 'floor']
  },
  validation: {
    columns: [['status', 'Evaluation Status'], ['production_ready', 'Production Ready'], ['history_source', 'History Source'], ['total_confirmed_bookings', 'Confirmed Bookings'], ['distinct_booking_dates', 'Distinct Dates'], ['date_from', 'Data From'], ['date_to', 'Data To'], ['rolling_folds', 'Rolling Folds'], ['mae', 'MAE'], ['rmse', 'RMSE'], ['recommendation_hit_rate_at_5', 'Leave-One-Out Hit Rate@5'], ['eligible_users', 'Eligible Users']],
    filters: []
  },
  'user-feedback': {
    columns: [['status', 'Collection Status'], ['response_count', 'Responses'], ['eligible_employee_count', 'Eligible Employees'], ['response_rate_percent', 'Response Rate (%)'], ['average_satisfaction_rating', 'Average Satisfaction (1–5)'], ['average_ease_rating', 'Average Ease (1–5)'], ['task_completion_distribution_percent', 'Task Completion Distribution (%)'], ['study_completed', 'Study Completed']],
    filters: []
  },
  'audit-log': {
    columns: [['created_at', 'Date and Time'], ['actor_id', 'Admin ID'], ['action', 'Action'], ['target_type', 'Target'], ['target_id', 'Target ID'], ['details', 'Details']],
    filters: ['action', 'target_type']
  },
  privacy: {
    columns: [['category', 'Data Category'], ['retention_days', 'Retention (days)'], ['eligible_records', 'Ready to purge'], ['policy', 'Policy']],
    filters: []
  }
}

const filterDetails = {
  employee_id: ['Emp ID', 'text', 'e.g. 12345'],
  location: ['Location', 'text', 'Location name'],
  floor: ['Floor', 'text', 'Floor name'],
  date: ['Date', 'date', ''],
  status: ['Status / Event', 'text', 'Status or event'],
  action: ['Action', 'text', 'e.g. booking.cancelled'],
  target_type: ['Target type', 'text', 'employee, booking, workspace']
}

function displayValue(value, key) {
  if (value == null || value === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  if (key === 'created_at' && typeof value === 'string') {
    const timestamp = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : `${value}Z`
    const date = new Date(timestamp)
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
      }).format(date)
    }
  }
  return String(value)
}

export default function AdminPage() {
  const [user, setUser] = useState(null)
  const [activeView, setActiveView] = useState('employees')
  const [draftFilters, setDraftFilters] = useState({})
  const [filterValues, setFilterValues] = useState({})
  const [items, setItems] = useState([])
  const [status, setStatus] = useState('Loading records…')
  const [horizonDays, setHorizonDays] = useState(7)
  const [page, setPage] = useState(0)
  const [totalCount, setTotalCount] = useState(0)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    if (!sessionStorage.getItem('flexdesk_token')) {
      window.location.replace('/login.html')
      return
    }
    apiFetch('/auth/me')
      .then(async (response) => {
        if (response.status === 401) {
          clearSession()
          window.location.replace('/login.html')
          return null
        }
        if (!response.ok) throw new Error('Unable to verify administrator access.')
        return response.json()
      })
      .then((currentUser) => {
        if (!currentUser) return
        if (currentUser.role !== 'admin') {
          window.location.replace('/')
          return
        }
        setUser(currentUser)
      })
      .catch((error) => setStatus(error.message))
  }, [])

  useEffect(() => {
    if (!user) return
    const params = new URLSearchParams()
    if (activeView === 'demand') params.set('horizon_days', String(horizonDays))
    if (!['demand', 'validation', 'user-feedback'].includes(activeView)) {
      params.set('limit', String(pageSize))
      params.set('offset', String(page * pageSize))
    }
    for (const [key, value] of Object.entries(filterValues)) {
      if (!value) continue
      const target = key === 'date'
        ? activeView === 'login-history' ? 'event_date' : 'booking_date'
        : key === 'status' && activeView === 'login-history' ? 'event' : key
      params.set(target, value)
    }
    setStatus(activeView === 'demand' ? 'Calculating demand estimate…' : activeView === 'validation' ? 'Calculating prototype evaluation…' : activeView === 'user-feedback' ? 'Loading aggregate feedback…' : 'Loading records…')
    const path = activeView === 'demand'
      ? `/predictions/demand?${params}`
      : activeView === 'validation'
        ? '/predictions/validation'
        : activeView === 'user-feedback'
          ? '/admin/user-feedback'
        : activeView === 'privacy'
          ? '/admin/privacy/retention'
        : `/admin/${activeView}?${params}`
    apiFetch(path)
      .then(async (response) => {
        if (response.status === 401) {
          clearSession()
          window.location.replace('/login.html')
          return null
        }
        if (response.status === 403) {
          window.location.replace('/')
          return null
        }
        const result = await response.json()
        if (!response.ok) {
          const detail = typeof result?.detail === 'string' ? result.detail : result?.detail?.message
          throw new Error(detail || 'Unable to load admin data.')
        }
        const rows = activeView === 'privacy' ? result.policies : activeView === 'user-feedback' ? [result] : result
        return { result: rows, total: Number(response.headers.get('X-Total-Count') || rows.length) }
      })
      .then((data) => {
        if (!data) return
        if (activeView === 'validation' || activeView === 'user-feedback') {
          setItems([data.result])
          setTotalCount(1)
          setStatus('')
        } else {
          setItems(data.result)
          setTotalCount(data.total || data.result.length)
          setStatus(data.result.length ? '' : 'No records found for these filters.')
        }
      })
      .catch((error) => setStatus(error.message))
  }, [activeView, filterValues, horizonDays, user, page, refreshKey])

  async function runAdminAction(path, method, body, successMessage) {
    setStatus('Saving changes…')
    try {
      const response = await apiFetch(path, {
        method,
        ...(body ? { body: JSON.stringify(body) } : {})
      })
      const result = await response.json()
      if (!response.ok) {
        const detail = typeof result?.detail === 'string' ? result.detail : result?.detail?.message
        throw new Error(detail || 'Unable to save changes.')
      }
      setStatus(typeof successMessage === 'function' ? successMessage(result) : successMessage)
      setRefreshKey((value) => value + 1)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to save changes.')
    }
  }

  function addEmployee() {
    const employeeId = window.prompt('Enter the new employee’s 5-digit ID:')
    if (employeeId === null) return
    const name = window.prompt('Enter the employee’s full name:')
    if (name === null) return
    const email = window.prompt('Enter the employee’s email (optional):') || null
    const department = window.prompt('Enter the employee’s department (optional):') || null
    runAdminAction('/admin/employees', 'POST', {
      employee_id: employeeId.trim(),
      name: name.trim(),
      email: email?.trim() || null,
      department: department?.trim() || null
    }, 'Employee added. Use Reset password to set their initial password.')
  }

  function handleRowAction(item) {
    if (activeView === 'employees') {
      const nextRole = item.role === 'admin' ? 'employee' : 'admin'
      if (window.confirm(`Change ${item.employee_id} to ${nextRole}?`)) {
        runAdminAction(`/admin/employees/${encodeURIComponent(item.employee_id)}`, 'PATCH', { role: nextRole }, 'Employee role updated.')
      }
    } else if (activeView === 'bookings' && item.status !== 'cancelled') {
      if (window.confirm(`Cancel this booking for ${item.employee_id}?`)) {
        runAdminAction(`/admin/bookings/${item.id}/cancel`, 'POST', null, 'Booking cancelled.')
      }
    }
  }

  function resetEmployeePassword(item) {
    if (!window.confirm(`Reset ${item.employee_id}'s password to the temporary default Desk123#? They should change it immediately after signing in.`)) return
    runAdminAction(
      `/admin/employees/${encodeURIComponent(item.employee_id)}/password`,
      'POST',
      null,
      (result) => `${result.message} Temporary password: ${result.temporary_password}`
    )
  }

  function updateWorkspaceStatus(item, nextStatus) {
    if (nextStatus !== item.status) {
      runAdminAction(`/admin/workspaces/${item.id}`, 'PATCH', { status: nextStatus }, 'Workspace status updated.')
    }
  }

  const selectedView = views[activeView]
  const demandSummary = activeView === 'demand' && items.length
    ? {
        inventory: items.reduce((sum, item) => sum + (Number(item.inventory) || 0), 0),
        predicted: items.reduce((sum, item) => sum + (Number(item.predicted_demand) || 0), 0),
        highest: [...items].sort((a, b) => Number(b.predicted_demand) - Number(a.predicted_demand))[0]
      }
    : null
  const validationSummary = activeView === 'validation'
    && items[0]?.history_source === 'representative_synthetic_database_history'
    ? items[0]
    : null
  const feedbackSummary = activeView === 'user-feedback' && items.length ? items[0] : null
  const supportsActions = ['employees', 'bookings', 'workspaces'].includes(activeView)
  const pageCount = Math.ceil(totalCount / pageSize)

  return (
    <div className="admin-page">
      <header className="admin-topbar">
        <a href="/" className="admin-brand">FLEXDESK<small>SMART WORKSPACE SYSTEM</small></a>
        <button type="button" onClick={() => logout().catch((error) => window.alert(error.message))}>Logout</button>
      </header>
      <main className="admin-main">
        <section className="admin-heading">
          <div><p>CONTROL CENTER</p><h1>Administration</h1></div>
          <span>{user?.name || 'Administrator access'}</span>
        </section>
        <nav className="admin-tabs" aria-label="Admin data views">
          {Object.keys(views).map((view) => (
            <button type="button" key={view} aria-selected={view === activeView} onClick={() => {
              setActiveView(view)
              setDraftFilters({})
              setFilterValues({})
              setPage(0)
            }}>
              {view === 'employees' ? 'Employees' : view === 'bookings' ? 'All Bookings' : view === 'login-history' ? 'Login History' : view === 'demand' ? 'Demand Estimate' : view === 'validation' ? 'Prototype Evaluation' : view === 'user-feedback' ? 'User Feedback' : view === 'audit-log' ? 'Audit Log' : view === 'privacy' ? 'Privacy & Retention' : 'Workspaces'}
            </button>
          ))}
        </nav>
        <section className="admin-panel">
          <form className="admin-filters" onSubmit={(event) => {
            event.preventDefault()
            setFilterValues(draftFilters)
            setPage(0)
          }}>
            {selectedView.filters.map((key) => {
              const [label, type, placeholder] = filterDetails[key]
              return (
                <div className="admin-filter" key={key}>
                  <label htmlFor={`admin-${key}`}>{label}</label>
                  <input id={`admin-${key}`} name={key} type={type} placeholder={placeholder} value={draftFilters[key] || ''} onChange={(event) => setDraftFilters((values) => ({ ...values, [key]: event.target.value }))} />
                </div>
              )
            })}
            {activeView === 'demand' && (
              <div className="admin-filter">
                <label htmlFor="demand-horizon">Forecast Horizon</label>
                <select id="demand-horizon" value={horizonDays} onChange={(event) => setHorizonDays(Number(event.target.value))}>
                  {[7, 14, 30].map((days) => <option key={days} value={days}>{days} days</option>)}
                </select>
              </div>
            )}
            <button type="submit">Apply filters</button>
            {activeView === 'employees' && <button type="button" onClick={addEmployee}>Add employee</button>}
            {activeView === 'privacy' && <button type="button" onClick={() => {
              if (window.confirm('Run the configured retention cleanup now? Only data older than the published retention periods will be removed.')) {
                runAdminAction('/admin/privacy/retention/run', 'POST', null, 'Retention cleanup completed.')
              }
            }}>Run cleanup now</button>}
          </form>
          {activeView === 'privacy' && <p className="admin-notice">Cleanup runs automatically at backend startup and every 24 hours. Booking records are retained; deletion requests anonymize the employee account instead.</p>}
          {validationSummary && <aside className="admin-notice data-provenance-notice" role="note">
            <strong>Prototype Evaluation is a practice test: it checks whether FLEXDESK’s demand estimates and workspace suggestions match past booking patterns. {validationSummary.production_ready ? 'This result does not by itself prove production readiness.' : 'It does not mean the system is ready for real-world use.'}</strong>
            Example: if FLEXDESK estimates 20 bookings and the sample records show 22, the estimate was off by 2. This test uses sample (synthetic) booking history, not live office occupancy: {validationSummary.total_confirmed_bookings} bookings across {validationSummary.distinct_booking_dates} dates{validationSummary.date_from && validationSummary.date_to ? ` (${validationSummary.date_from} to ${validationSummary.date_to})` : ''}. Recommendation results include only {validationSummary.eligible_users} eligible users, so treat these numbers as an early check—not a guarantee of real-world accuracy.
          </aside>}
          {activeView === 'demand' && <aside className="admin-notice data-provenance-notice" role="note">
            Demand figures use a heuristic weekday average with a capped recent-booking trend, not a trained time-series model. The 7-day booking rate is based on booking-record counts divided by catalog workspaces and days; it is not time-weighted, sensor-based, or live occupancy. The displayed history volume is not a statistical confidence interval.
          </aside>}
          {feedbackSummary && <aside className="admin-notice data-provenance-notice feedback-summary-notice" role="note">
            <strong>{feedbackSummary.details_suppressed ? 'Collecting voluntary responses — no satisfaction results available yet.' : 'Aggregate voluntary survey feedback; this is not a completed user study.'}</strong>
            {feedbackSummary.details_suppressed
              ? ` Rating details and participation rates remain hidden until at least ${feedbackSummary.minimum_responses_for_summary} responses are received. Current response count: ${feedbackSummary.response_count}.`
              : ` ${feedbackSummary.study_note}`}
            <br />{feedbackSummary.privacy_note}
          </aside>}
          {demandSummary && (
            <section className="demand-summary" aria-label="Demand forecast summary">
              <article><span>Total inventory</span><strong>{demandSummary.inventory}</strong></article>
              <article><span>Predicted bookings</span><strong>{Math.round(demandSummary.predicted)}</strong></article>
              <article><span>Highest demand</span><strong>{demandSummary.highest?.workspace_type || '—'}</strong></article>
              <article><span>History volume</span><strong>{demandSummary.highest?.history_volume || 'low'}</strong></article>
            </section>
          )}
          {status
            ? <div className={`admin-result${status.startsWith('Unable') || status.startsWith('Request') ? ' error' : ''}`} role="status">{status}</div>
            : <div className="admin-table-wrap">
                <table>
                  <thead><tr>{selectedView.columns.map(([, label]) => <th key={label}>{label}</th>)}{supportsActions && <th>Actions</th>}</tr></thead>
                  <tbody>
                    {items.map((item, index) => (
                      <tr key={`${item.id ?? item.employee_id ?? item.workspace ?? item.event}-${index}`}>
                        {selectedView.columns.map(([key]) => <td key={key}>{displayValue(item[key], key)}</td>)}
                        {supportsActions && (
                          <td className="admin-actions">
                            {activeView === 'employees' && <>
                              <button type="button" onClick={() => handleRowAction(item)}>{item.role === 'admin' ? 'Remove admin' : 'Make admin'}</button>
                              <button type="button" onClick={() => resetEmployeePassword(item)}>Reset password</button>
                            </>}
                            {activeView === 'bookings' && item.status !== 'cancelled' && <button type="button" onClick={() => handleRowAction(item)}>Cancel booking</button>}
                            {activeView === 'workspaces' && item.id != null && (
                              <select aria-label={`Set status for ${item.workspace}`} value={item.status || 'available'} onChange={(event) => updateWorkspaceStatus(item, event.target.value)}>
                                {['available', 'maintenance', 'unavailable'].map((value) => <option key={value} value={value}>{value}</option>)}
                              </select>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
          {!status && pageCount > 1 && (
            <nav className="admin-pagination" aria-label="Pagination">
              <span>{page * pageSize + 1}–{Math.min((page + 1) * pageSize, totalCount)} of {totalCount}</span>
              <button type="button" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>Previous</button>
              <button type="button" disabled={page + 1 >= pageCount} onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}>Next</button>
            </nav>
          )}
        </section>
      </main>
    </div>
  )
}
