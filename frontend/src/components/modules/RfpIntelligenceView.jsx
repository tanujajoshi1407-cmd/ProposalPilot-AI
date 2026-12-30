import { useEffect, useState, useCallback, useMemo } from 'react'
import { motion } from 'framer-motion'
import { api } from '../../services/api'
import { isMissingGeminiKeyError } from '../../utils/aiErrors'
import AiConfigNotice from '../AiConfigNotice'
import {
  IconAlert,
  IconDocument,
  IconRefresh,
  IconSearch,
  IconSpark,
} from '../motion/Icons'

const CATEGORY_LABELS = {
  all: 'All Items',
  mandatory: 'Mandatory',
  technical: 'Technical',
  eligibility: 'Eligibility',
  deadline: 'Deadlines',
  deliverable: 'Deliverables',
  required_document: 'Required Docs',
  evaluation: 'Evaluation',
  financial: 'Financial',
  clause: 'Important Clauses',
}

export default function RfpIntelligenceView({
  projectId,
  hasRfpDoc,
  aiStatus,
  onRefreshAiStatus,
  onDataChanged,
}) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [activeCategory, setActiveCategory] = useState('all')
  const [priorityFilter, setPriorityFilter] = useState('all') // all | mandatory | optional
  const [searchQuery, setSearchQuery] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await api.getRfpAnalysis(projectId)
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
    setRunning(true)
    setError('')
    try {
      const result = await api.runRfpAnalysis(projectId)
      setData(result)
      setActiveCategory('all')
      setPriorityFilter('all')
      setSearchQuery('')
      if (onDataChanged) onDataChanged()
    } catch (err) {
      if (isMissingGeminiKeyError(err)) {
        if (onRefreshAiStatus) onRefreshAiStatus()
      } else {
        setError(err.message)
      }
    } finally {
      setRunning(false)
    }
  }

  const requirements = useMemo(() => data?.requirements || [], [data])

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return requirements.filter((item) => {
      if (activeCategory !== 'all' && item.category !== activeCategory) return false
      if (priorityFilter === 'mandatory' && !item.mandatory) return false
      if (priorityFilter === 'optional' && item.mandatory) return false
      if (q) {
        const hay = `${item.item_code} ${item.title} ${item.description} ${item.source_ref || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [requirements, activeCategory, priorityFilter, searchQuery])

  return (
    <div className="module-container mod-rfp">
      <AiConfigNotice
        aiStatus={aiStatus}
        capability="automated RFP extraction"
        onRefreshStatus={onRefreshAiStatus}
      />

      <div className="module-toolbar">
        <div className="module-kpis">
          <div className="kpi-chip">
            <span className="kpi-value font-mono">{data?.total || 0}</span>
            <span className="kpi-label">Extracted Items</span>
          </div>
          <div className="kpi-chip kpi-red">
            <span className="kpi-value font-mono">{data?.mandatory_count || 0}</span>
            <span className="kpi-label">Mandatory</span>
          </div>
          <div className="kpi-chip">
            <span className="kpi-value font-mono">
              {Object.keys(data?.category_counts || {}).length}
            </span>
            <span className="kpi-label">Categories</span>
          </div>
        </div>

        <button
          type="button"
          className="btn-module-action btn-rfp-accent"
          onClick={handleRun}
          disabled={running || !hasRfpDoc || !aiStatus?.configured}
          title={!aiStatus?.configured ? 'Add GEMINI_API_KEY to backend/.env first' : undefined}
        >
          {running ? (
            <>
              <span className="btn-spinner" aria-hidden="true" />
              <span>Analyzing RFP...</span>
            </>
          ) : requirements.length ? (
            <>
              <IconRefresh size={15} />
              <span>Re-run Analysis</span>
            </>
          ) : (
            <>
              <IconSpark size={15} />
              <span>Analyze RFP with AI</span>
            </>
          )}
        </button>
      </div>

      {!hasRfpDoc && (
        <div className="module-empty-state">
          <div className="empty-icon-ring rfp">
            <IconDocument size={26} />
          </div>
          <h3>Upload an RFP document first</h3>
          <p>
            Return to the project sheet and upload a PDF or DOCX Request for Proposal so
            ProposalPilot AI can extract requirements with exact page references.
          </p>
        </div>
      )}

      {error && (
        <div className="status-banner status-error" role="alert">
          <IconAlert size={15} />
          <span>{error}</span>
        </div>
      )}

      {data?.summary && (
        <div className="module-summary-card">
          <span className="section-label">EDITORIAL BRIEF · RFP OVERVIEW</span>
          <p>{data.summary}</p>
        </div>
      )}

      {loading ? (
        <div className="module-loading">
          <span className="loading-orb red" aria-hidden="true" />
          <span>Loading extracted requirements...</span>
        </div>
      ) : requirements.length === 0 ? (
        hasRfpDoc && (
          <div className="module-empty-state">
            <div className="empty-icon-ring rfp">
              <IconSpark size={26} />
            </div>
            <h3>Ready to dissect your RFP</h3>
            <p>
              Click &ldquo;Analyze RFP with AI&rdquo; to extract mandatory requirements,
              deadlines, deliverables, evaluation criteria, financial terms and clauses
              with traceable page references.
            </p>
          </div>
        )
      ) : (
        <>
          {/* Search + Priority Filter Controls */}
          <div className="module-filter-bar">
            <div className="search-field">
              <IconSearch size={15} className="search-icon" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search requirements, IDs or page refs..."
                aria-label="Search extracted requirements"
              />
            </div>

            <div className="segmented-mini" role="group" aria-label="Filter by priority">
              {[
                ['all', 'All'],
                ['mandatory', 'Mandatory'],
                ['optional', 'Other'],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={priorityFilter === val ? 'seg-active' : ''}
                  onClick={() => setPriorityFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="filter-pill-row" role="tablist" aria-label="Filter requirements by category">
            {Object.entries(CATEGORY_LABELS).map(([key, label]) => {
              const count = key === 'all' ? requirements.length : data?.category_counts?.[key] || 0
              if (key !== 'all' && count === 0) return null
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={activeCategory === key}
                  className={`filter-pill ${activeCategory === key ? 'active-pill-red' : ''}`}
                  onClick={() => setActiveCategory(key)}
                >
                  {label} <span className="pill-count font-mono">{count}</span>
                </button>
              )
            })}
          </div>

          {filtered.length === 0 ? (
            <div className="module-empty-state compact">
              <p>No requirements match your current search or filters.</p>
            </div>
          ) : (
            <div className="insight-items-grid">
              {filtered.map((req, idx) => (
                <motion.article
                  key={req.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(idx * 0.025, 0.25), duration: 0.3 }}
                  className="analysis-item-card border-rfp"
                >
                  <div className="analysis-card-head">
                    <div className="badge-cluster">
                      <span className="code-badge font-mono">{req.item_code}</span>
                      <span className="cat-badge">
                        {CATEGORY_LABELS[req.category] || req.category}
                      </span>
                      {req.mandatory && <span className="mandatory-badge">Mandatory</span>}
                    </div>
                    {req.source_ref && (
                      <span className="source-ref-pill font-mono">{req.source_ref}</span>
                    )}
                  </div>

                  <h4>{req.title}</h4>
                  <p>{req.description}</p>

                  {req.metadata?.details && (
                    <p className="analysis-detail-note">{req.metadata.details}</p>
                  )}

                  <div className="analysis-card-foot">
                    {req.evidence_refs?.length > 0 ? (
                      <span className="ev-linked-tag font-mono">
                        Linked: {req.evidence_refs.join(', ')}
                      </span>
                    ) : req.evidence_status === 'gap' ? (
                      <span className="ev-gap-pill">[EVIDENCE GAP]</span>
                    ) : (
                      <span className="muted-ink">Map proof in Evidence Intelligence</span>
                    )}
                  </div>
                </motion.article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
