import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { motion } from 'framer-motion'
import { api } from '../../services/api'
import { isMissingGeminiKeyError, isTransientGeminiError } from '../../utils/aiErrors'
import AiConfigNotice from '../AiConfigNotice'
import { IconAlert, IconRadar, IconRefresh } from '../motion/Icons'

const RISK_CATEGORY_LABELS = {
  ambiguous_clause: 'Ambiguous Clause',
  eligibility: 'Strict Eligibility',
  unclear_deliverable: 'Unclear Deliverable',
  tight_deadline: 'Tight Deadline',
  penalty: 'Penalty / SLA',
  legal_contractual: 'Legal & Contractual',
  missing_information: 'Missing Information',
  disqualification: 'Disqualification Risk',
}

/**
 * Deterministic SVG radar plotting actual project risks by severity ring.
 */
function VisualRiskRadar({ risks = [] }) {
  const dots = useMemo(() => {
    return risks.slice(0, 24).map((risk, idx) => {
      const sev = (risk.severity || 'Low').toLowerCase()
      const radius = sev === 'high' ? 30 + (idx % 3) * 6 : sev === 'medium' ? 56 + (idx % 3) * 6 : 80 + (idx % 2) * 6
      const angleDeg = (idx * 137.5) % 360
      const rad = (angleDeg * Math.PI) / 180
      const cx = 110 + Math.cos(rad) * radius
      const cy = 110 + Math.sin(rad) * radius
      const color = sev === 'high' ? '#c91832' : sev === 'medium' ? '#f08a28' : '#159b88'
      return { id: risk.id, code: risk.item_code, cx, cy, color, sev }
    })
  }, [risks])

  return (
    <div className="visual-radar-card" aria-label="Risk severity radar visualization">
      <svg viewBox="0 0 220 220" className="radar-svg" role="img" aria-label="Plotted risk distribution">
        <defs>
          <radialGradient id="radarGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#c91832" stopOpacity="0.16" />
            <stop offset="60%" stopColor="#f08a28" stopOpacity="0.09" />
            <stop offset="100%" stopColor="#159b88" stopOpacity="0.03" />
          </radialGradient>
        </defs>
        <circle cx="110" cy="110" r="96" fill="url(#radarGlow)" stroke="rgba(33,25,29,0.14)" strokeWidth="1" />
        <circle cx="110" cy="110" r="68" fill="none" stroke="rgba(33,25,29,0.12)" strokeDasharray="3 4" />
        <circle cx="110" cy="110" r="40" fill="none" stroke="rgba(201,24,50,0.28)" />
        <line x1="110" y1="14" x2="110" y2="206" stroke="rgba(33,25,29,0.08)" />
        <line x1="14" y1="110" x2="206" y2="110" stroke="rgba(33,25,29,0.08)" />
        <g className="radar-sweep-arm">
          <path d="M110 110 L110 14 A96 96 0 0 1 178 42 Z" fill="rgba(240,138,40,0.16)" />
        </g>
        {dots.map((d) => (
          <g key={d.id}>
            <circle cx={d.cx} cy={d.cy} r={d.sev === 'high' ? 6.5 : 5} fill={d.color} fillOpacity="0.24" />
            <circle cx={d.cx} cy={d.cy} r={d.sev === 'high' ? 3.8 : 3} fill={d.color}>
              <title>{`${d.code} (${d.sev})`}</title>
            </circle>
          </g>
        ))}
        <circle cx="110" cy="110" r="3" fill="#21191d" />
      </svg>
      <div className="radar-legend font-mono">
        <span><i style={{ background: '#c91832' }} />Inner: High</span>
        <span><i style={{ background: '#f08a28' }} />Mid: Medium</span>
        <span><i style={{ background: '#159b88' }} />Outer: Low</span>
      </div>
    </div>
  )
}

export default function RiskRadarView({
  projectId,
  hasRfpDoc,
  aiStatus,
  onRefreshAiStatus,
  onDataChanged,
}) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [statusNote, setStatusNote] = useState('')
  const [error, setError] = useState('')
  const [errorIsTransient, setErrorIsTransient] = useState(false)
  const [scanFailed, setScanFailed] = useState(false)
  const [severityFilter, setSeverityFilter] = useState('All')
  const retryTimerRef = useRef(null)

  const clearRetryTimer = () => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
  }

  useEffect(() => {
    return () => clearRetryTimer()
  }, [])

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await api.getRiskRadar(projectId)
      setData(result)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleRun = async () => {
    clearRetryTimer()
    setRunning(true)
    setError('')
    setErrorIsTransient(false)
    setScanFailed(false)
    setStatusNote('Scanning RFP risks with Gemini...')

    // If the request runs longer than a typical scan, inform the user that
    // the backend may be automatically retrying a transient Gemini spike.
    retryTimerRef.current = setTimeout(() => {
      setStatusNote('Gemini is temporarily busy. Retrying automatically...')
    }, 6500)

    try {
      const result = await api.runRiskRadar(projectId)
      setData(result)
      setScanFailed(false)
      setSeverityFilter('All')
      if (onDataChanged) onDataChanged()
    } catch (err) {
      if (isMissingGeminiKeyError(err)) {
        if (onRefreshAiStatus) onRefreshAiStatus()
      } else {
        const transient = isTransientGeminiError(err)
        setErrorIsTransient(transient)
        setScanFailed(true)
        setError(
          transient
            ? err.message || 'Gemini is temporarily busy. Please try again in a moment.'
            : err.message || 'Risk Radar scan failed. Please try again.'
        )
      }
    } finally {
      clearRetryTimer()
      setStatusNote('')
      setRunning(false)
    }
  }

  const risks = data?.risks || []
  const hasValidScan = Boolean(data && risks.length > 0)
  const filtered =
    severityFilter === 'All' ? risks : risks.filter((r) => r.severity === severityFilter)

  const highCount = data?.severity_counts?.High || 0
  const medCount = data?.severity_counts?.Medium || 0
  const lowCount = data?.severity_counts?.Low || 0
  const totalCount = Math.max(1, highCount + medCount + lowCount)

  return (
    <div className="module-container mod-risk">
      <AiConfigNotice
        aiStatus={aiStatus}
        capability="live Risk Radar scans"
        onRefreshStatus={onRefreshAiStatus}
      />

      <div className="module-toolbar">
        <div className="module-kpis">
          <div className="kpi-chip kpi-high">
            <span className="kpi-value font-mono">{hasValidScan ? highCount : '—'}</span>
            <span className="kpi-label">High Risk</span>
          </div>
          <div className="kpi-chip kpi-medium">
            <span className="kpi-value font-mono">{hasValidScan ? medCount : '—'}</span>
            <span className="kpi-label">Medium Risk</span>
          </div>
          <div className="kpi-chip kpi-low">
            <span className="kpi-value font-mono">{hasValidScan ? lowCount : '—'}</span>
            <span className="kpi-label">Low Risk</span>
          </div>
        </div>

        <button
          type="button"
          className="btn-module-action btn-risk-accent"
          onClick={handleRun}
          disabled={running || !hasRfpDoc || !aiStatus?.configured}
          title={!aiStatus?.configured ? 'Add GEMINI_API_KEY to backend/.env first' : undefined}
        >
          {running ? (
            <>
              <span className="btn-spinner dark" aria-hidden="true" />
              <span>{statusNote.includes('Retrying') ? 'Retrying Scan...' : 'Scanning Risks...'}</span>
            </>
          ) : risks.length ? (
            <>
              <IconRefresh size={15} />
              <span>Re-scan Risk Radar</span>
            </>
          ) : (
            <>
              <IconRadar size={16} />
              <span>Run Risk Radar Scan</span>
            </>
          )}
        </button>
      </div>

      {running && statusNote && (
        <div className="status-banner status-info" role="status" aria-live="polite">
          <span className="btn-spinner dark" aria-hidden="true" />
          <span>{statusNote}</span>
        </div>
      )}

      {!hasRfpDoc && (
        <div className="module-empty-state">
          <div className="empty-icon-ring amber">
            <IconRadar size={26} />
          </div>
          <h3>Upload an RFP document first</h3>
          <p>
            Risk Radar inspects your uploaded RFP for ambiguous clauses, strict eligibility
            gates, tight deadlines, penalties and disqualification traps.
          </p>
        </div>
      )}

      {error && (
        <div
          className={`status-banner ${errorIsTransient ? 'status-warning-retry' : 'status-error'} status-with-action`}
          role="alert"
        >
          <div className="status-banner-content">
            <IconAlert size={16} />
            <div>
              <strong>
                {errorIsTransient ? 'Gemini is temporarily busy' : 'Risk Radar scan failed'}
              </strong>
              <span>{error}</span>
            </div>
          </div>
          <button
            type="button"
            className="btn-retry-inline"
            onClick={handleRun}
            disabled={running || !hasRfpDoc || !aiStatus?.configured}
          >
            <IconRefresh size={13} />
            <span>Retry Scan</span>
          </button>
        </div>
      )}

      {loading ? (
        <div className="module-loading">
          <span className="loading-orb amber" aria-hidden="true" />
          <span>Loading risk radar findings...</span>
        </div>
      ) : risks.length === 0 ? (
        hasRfpDoc && !scanFailed && !running && (
          <div className="module-empty-state">
            <div className="empty-icon-ring amber">
              <IconRadar size={26} />
            </div>
            <h3>No risks scanned yet</h3>
            <p>
              Run Risk Radar to flag hidden contractual traps, unclear deliverables, tight
              timelines and missing RFP details before committing bid effort.
            </p>
          </div>
        )
      ) : (
        <>
          <div className="radar-overview-grid">
            <VisualRiskRadar risks={risks} />

            <div className="radar-summary-stack">
              {data?.overview && (
                <div className="module-summary-card summary-amber">
                  <span className="section-label">RISK ASSESSMENT OVERVIEW</span>
                  <p>{data.overview}</p>
                </div>
              )}

              <div className="severity-meter-card">
                <div className="severity-meter-head">
                  <span className="section-label">SEVERITY DISTRIBUTION</span>
                  <span className="muted-ink font-mono">{risks.length} TOTAL</span>
                </div>
                <div className="severity-stacked-bar" aria-label="Risk severity ratio">
                  {highCount > 0 && (
                    <span
                      style={{ flexGrow: highCount / totalCount, background: '#c91832' }}
                      title={`High: ${highCount}`}
                    />
                  )}
                  {medCount > 0 && (
                    <span
                      style={{ flexGrow: medCount / totalCount, background: '#f08a28' }}
                      title={`Medium: ${medCount}`}
                    />
                  )}
                  {lowCount > 0 && (
                    <span
                      style={{ flexGrow: lowCount / totalCount, background: '#159b88' }}
                      title={`Low: ${lowCount}`}
                    />
                  )}
                </div>
                <div className="severity-counts-row">
                  <span><strong style={{ color: '#c91832' }}>{highCount}</strong> High</span>
                  <span><strong style={{ color: '#a35309' }}>{medCount}</strong> Medium</span>
                  <span><strong style={{ color: '#0c6e60' }}>{lowCount}</strong> Low</span>
                </div>
              </div>
            </div>
          </div>

          <div className="filter-pill-row" role="tablist" aria-label="Filter risks by severity">
            {['All', 'High', 'Medium', 'Low'].map((sev) => {
              const count = sev === 'All' ? risks.length : data?.severity_counts?.[sev] || 0
              return (
                <button
                  key={sev}
                  type="button"
                  role="tab"
                  aria-selected={severityFilter === sev}
                  className={`filter-pill ${severityFilter === sev ? 'active-pill-amber' : ''}`}
                  onClick={() => setSeverityFilter(sev)}
                >
                  {sev} <span className="pill-count font-mono">{count}</span>
                </button>
              )
            })}
          </div>

          <div className="insight-items-grid">
            {filtered.map((risk, idx) => (
              <motion.article
                key={risk.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(idx * 0.03, 0.25), duration: 0.3 }}
                className={`analysis-item-card severity-border-${risk.severity.toLowerCase()}`}
              >
                <div className="analysis-card-head">
                  <div className="badge-cluster">
                    <span className="code-badge font-mono">{risk.item_code}</span>
                    <span className={`sev-badge sev-${risk.severity.toLowerCase()}`}>
                      {risk.severity}
                    </span>
                    <span className="cat-badge">
                      {RISK_CATEGORY_LABELS[risk.category] || risk.category}
                    </span>
                  </div>
                  {risk.source_ref && (
                    <span className="source-ref-pill font-mono">{risk.source_ref}</span>
                  )}
                </div>

                <h4>{risk.title}</h4>
                <p>{risk.explanation}</p>

                {risk.suggested_action && (
                  <div className="mitigation-box">
                    <strong>Mitigation:</strong> {risk.suggested_action}
                  </div>
                )}
              </motion.article>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
