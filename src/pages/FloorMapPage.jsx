import { useEffect, useRef, useState } from 'react'
import { request } from '../api'
import floorMapHtml from '../legacy/availability-floor-map.html?raw'

export default function FloorMapPage() {
  const host = useRef(null)
  const [error, setError] = useState('')
  const [recommendations, setRecommendations] = useState([])
  const [recommendationsLoading, setRecommendationsLoading] = useState(true)
  const [searchCriteria, setSearchCriteria] = useState(null)
  const [recommendationsOpen, setRecommendationsOpen] = useState(false)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [assistantInput, setAssistantInput] = useState('Find me a quiet desk with a monitor tomorrow')
  const [assistantLoading, setAssistantLoading] = useState(false)
  const [assistantMessages, setAssistantMessages] = useState([
    { role: 'assistant', text: 'I use keyword and pattern matching, not an LLM. Tell me the date, location, workspace type, time, and facilities you need. If you omit a time, I use 09:00-17:00.' }
  ])

  useEffect(() => {
    const token = sessionStorage.getItem('flexdesk_token')
    const user = JSON.parse(sessionStorage.getItem('flexdesk_user') || 'null')
    if (!token || !user?.id) {
      const next = window.location.pathname + window.location.search + window.location.hash
      window.location.replace(`/login.html?next=${encodeURIComponent(next)}`)
      return undefined
    }

    const today = new Date()
    const bookingDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`

    let hierarchy = []
    request('/locations/hierarchy').then((items) => { hierarchy = items }).catch(() => { hierarchy = [] })

    const loadRecommendations = async (criteria = {}) => {
      setRecommendationsLoading(true)
      try {
        const location = hierarchy.find((item) => item.name === criteria.location)
        const floor = location?.floors?.find((item) => item.name === criteria.floor)
        const bay = floor?.bays?.find((item) => item.name === criteria.bay)
        const dates = Array.isArray(criteria.bookingDates) && criteria.bookingDates.length
          ? criteria.bookingDates
          : [criteria.date || bookingDate]
        const results = await Promise.all(dates.map((date) => request('/recommendations', {
          method: 'POST',
          body: JSON.stringify({
            booking_date: date,
            start_time: criteria.allDay ? '09:00:00' : `${criteria.from || '09:00'}:00`,
            end_time: criteria.allDay ? '17:00:00' : `${criteria.to || '17:00'}:00`,
            location_id: location?.id || null,
            floor_id: floor?.id || null,
            bay_id: bay?.id || null,
            workspace_type: criteria.bookingType?.toLowerCase() || null,
            capacity: criteria.capacity || 1,
            required_facilities: [],
            limit: 50
          })
        })))
        const items = results[0].filter((item) =>
          results.every((result) => result.some((candidate) => candidate.workspace.id === item.workspace.id))
        )
        setRecommendations(items.slice(0, 3))
      } catch {
        setRecommendations([])
      } finally {
        setRecommendationsLoading(false)
      }
    }

    loadRecommendations()
    const handleSearchChanged = (event) => {
      const criteria = event.detail || {}
      setSearchCriteria(criteria)
      loadRecommendations(criteria)
    }
    const handleRecommendationsRefresh = (event) => {
      loadRecommendations(event.detail || {})
    }
    window.addEventListener('flexdesk-search-changed', handleSearchChanged)
    window.addEventListener('flexdesk-recommendations-refresh', handleRecommendationsRefresh)

    const source = new DOMParser().parseFromString(floorMapHtml, 'text/html')
    const addedStyles = [...source.head.querySelectorAll('style')].map((original) => {
      const style = document.createElement('style')
      style.textContent = original.textContent
      document.head.append(style)
      return style
    })
    const scripts = [...source.querySelectorAll('script')]
    source.body.querySelectorAll('script').forEach((script) => script.remove())
    host.current.innerHTML = source.body.innerHTML

    let cancelled = false
    const addedScripts = []
    async function executeScripts() {
      for (const original of scripts) {
        if (cancelled) return
        const script = document.createElement('script')
        if (original.src) {
          script.src = new URL(original.getAttribute('src'), window.location.origin).href
          script.async = false
          const loaded = new Promise((resolve, reject) => {
            script.onload = resolve
            script.onerror = () => reject(new Error(`Could not load ${original.getAttribute('src')}.`))
          })
          document.head.append(script)
          addedScripts.push(script)
          await loaded
        } else {
          script.textContent = original.textContent
          document.body.append(script)
          addedScripts.push(script)
        }
      }
    }
    executeScripts().catch((cause) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'Unable to load the workspace map.')
    })

    return () => {
      cancelled = true
      window.removeEventListener('flexdesk-search-changed', handleSearchChanged)
      window.removeEventListener('flexdesk-recommendations-refresh', handleRecommendationsRefresh)
      addedScripts.forEach((script) => script.remove())
      addedStyles.forEach((style) => style.remove())
      if (host.current) host.current.replaceChildren()
    }
  }, [])

  const sendAssistantQuery = async (event) => {
    event?.preventDefault()
    const query = assistantInput.trim()
    if (!query) return
    setAssistantMessages((messages) => [...messages, { role: 'user', text: query }])
    setAssistantInput('')
    setAssistantLoading(true)
    try {
      const result = await request('/assistant/query', {
        method: 'POST',
        body: JSON.stringify({ query })
      })
      setAssistantMessages((messages) => [
        ...messages,
        {
          role: 'assistant',
          text: result.answer,
          recommendations: result.recommendations,
          criteria: result.criteria,
          timeAssumption: result.time_assumption
        }
      ])
    } catch (cause) {
      setAssistantMessages((messages) => [...messages, {
        role: 'assistant',
        text: cause instanceof Error ? cause.message : 'The assistant could not complete that search.'
      }])
    } finally {
      setAssistantLoading(false)
    }
  }

  const reserveRecommendation = async (item, assistantCriteria = null) => {
    const criteria = assistantCriteria || searchCriteria || {}
    const today = new Date()
    const bookingDate = criteria.booking_date || criteria.date || `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    const bookingDates = Array.isArray(criteria.bookingDates) && criteria.bookingDates.length
      ? criteria.bookingDates
      : [bookingDate]
    try {
      await request(bookingDates.length > 1 ? '/bookings/multi-day' : '/bookings', {
        method: 'POST',
        body: JSON.stringify({
          ...(bookingDates.length > 1
            ? { workspace_ids: [item.workspace.id], booking_dates: bookingDates }
            : { workspace_id: item.workspace.id, booking_date: bookingDate }),
          start_time: criteria.allDay ? '09:00:00' : `${criteria.start_time || criteria.from || '09:00'}${criteria.start_time?.includes(':') ? '' : ':00'}`,
          end_time: criteria.allDay ? '17:00:00' : `${criteria.end_time || criteria.to || '17:00'}${criteria.end_time?.includes(':') ? '' : ':00'}`
        })
      })
      setRecommendations((current) => current.filter((entry) => entry.workspace.id !== item.workspace.id))
      const dateLabel = bookingDates.length > 1 ? `${bookingDates[0]} through ${bookingDates.at(-1)}` : bookingDate
      setAssistantMessages((messages) => [...messages, { role: 'assistant', text: `Booked ${item.workspace.name} successfully for ${dateLabel}.` }])
      window.dispatchEvent(new CustomEvent('flexdesk-recommendation-booked', { detail: item }))
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unable to reserve this workspace.'
      if (assistantCriteria) {
        setAssistantMessages((messages) => [...messages, { role: 'assistant', text: message }])
      } else {
        setError(message)
      }
    }
  }

  return <>
    {recommendationsOpen && <aside className="ai-recommendations" aria-label="Rule-based workspace recommendations" aria-live="polite">
      <div className="ai-recommendations-heading">
        <span>Workspace recommendations</span>
        <strong>{recommendationsLoading ? 'Finding matches…' : `${recommendations.length} matches`}</strong>
      </div>
      <p>Rule-based ranking from availability, preferences, and your confirmed booking history; no learned model is used.</p>
      {!recommendationsLoading && recommendations.length === 0 && <p>No matches for this search yet. Try another date, time, or workspace type.</p>}
      <div className="ai-recommendation-list">
        {recommendations.map(({ workspace, score, reasons }) => (
          <article className="ai-recommendation-card" key={workspace.id}>
            <div>
              <strong>{workspace.name}</strong>
              <span>{workspace.workspace_type} · capacity {workspace.capacity}</span>
            </div>
            <div className="ai-recommendation-score">{score}<small>score</small></div>
            <p>{reasons?.[0] || 'Available for your selected time'}</p>
            <button type="button" className="ai-recommendation-action" onClick={() => reserveRecommendation({ workspace, score, reasons })}>Reserve</button>
          </article>
        ))}
      </div>
    </aside>}
    <button
      type="button"
      className="ai-picks-launcher"
      aria-expanded={recommendationsOpen}
      onClick={() => {
        const opening = !recommendationsOpen
        setRecommendationsOpen(opening)
        if (opening) {
          setAssistantOpen(false)
          window.dispatchEvent(new CustomEvent('flexdesk-recommendations-refresh', { detail: searchCriteria || {} }))
        }
      }}
    >
      ✳ <span>Workspace Recommendations</span>
    </button>
    <button type="button" className="assistant-launcher" aria-expanded={assistantOpen} onClick={() => {
      const opening = !assistantOpen
      setAssistantOpen(opening)
      if (opening) setRecommendationsOpen(false)
    }}>☏ <span>Workspace Assistant</span></button>
    {assistantOpen && <aside className="assistant-panel" aria-label="Workspace assistant">
      <header><div><strong>FLEXDESK Assistant</strong><span>Keyword-based search helper · not an LLM</span></div><button type="button" aria-label="Close assistant" onClick={() => setAssistantOpen(false)}>×</button></header>
      <div className="assistant-messages">
        {assistantLoading && <div className="assistant-message assistant"><p>Searching available workspaces…</p></div>}
        {assistantMessages.map((message, index) => (
          <div className={`assistant-message ${message.role}`} key={index}>
            <p>{message.text}</p>
            {message.timeAssumption && <small className="assistant-assumption">{message.timeAssumption}</small>}
            {message.recommendations?.map((item) => (
              <article className="assistant-result" key={item.workspace.id}>
                <div><strong>{item.workspace.name}</strong><span>{item.location_name} · {item.floor_name} · {item.bay_name}</span></div>
                <button type="button" onClick={() => reserveRecommendation(item, message.criteria)}>Reserve · {item.score}</button>
              </article>
            ))}
          </div>
        ))}
      </div>
      <div className="assistant-suggestions">
        {['Find a desk tomorrow', 'Meeting room for 4', 'Quiet focus room at 10:00'].map((suggestion) => <button type="button" key={suggestion} onClick={() => { setAssistantInput(suggestion); window.requestAnimationFrame(() => document.querySelector('.assistant-form')?.requestSubmit()) }}>{suggestion}</button>)}
      </div>
      <form className="assistant-form" onSubmit={sendAssistantQuery}><input value={assistantInput} onChange={(event) => setAssistantInput(event.target.value)} aria-label="Ask for a workspace" placeholder="Try: find a quiet desk in Bengaluru tomorrow" /><button type="submit" disabled={assistantLoading} aria-label="Send message">→</button></form>
    </aside>}
    <div ref={host} className="legacy-map-root" />
    {error && <p className="map-load-error" role="alert">{error}</p>}
  </>
}
