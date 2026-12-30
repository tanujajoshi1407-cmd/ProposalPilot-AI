import { useEffect, useState, useCallback, useMemo } from 'react'
import { motion } from 'framer-motion'
import { api } from '../../services/api'
import { isMissingGeminiKeyError } from '../../utils/aiErrors'
import AiConfigNotice from '../AiConfigNotice'
import {
  IconAlert,
  IconCompass,
  IconDownload,
  IconPen,
  IconRefresh,
  IconSearch,
  IconShieldCheck,
  IconSpark,
} from '../motion/Icons'

const COMPLIANCE_STATUSES = [
  'Compliant',
  'Partially Compliant',
  'Non-Compliant',
  'Evidence Missing',
  'Pending Review',
]

export default function ComplianceScoreView({
  projectId,
  hasRfpDoc,
  aiStatus,
  onRefreshAiStatus,
  onDataChanged,
}) {
  const [activeTab, setActiveTab] = useState('matrix')
  const [matrix, setMatrix] = useState(null)
  const [matrixSearch, setMatrixSearch] = useState('')
  const [matrixFilter, setMatrixFilter] = useState('all')

  const [proposal, setProposal] = useState(null)
  const [draftSections, setDraftSections] = useState([])
  const [draftTitle, setDraftTitle] = useState('')
  const [isDirty, setIsDirty] = useState(false)
  const [activeSectionIdx, setActiveSectionIdx] = useState(0)

  const [audit, setAudit] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busyAction, setBusyAction] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [matRes, propRes, audRes] = await Promise.all([
        api.getCompliance(projectId),
        api.getProposal(projectId),
        api.getAudit(projectId),
      ])
      setMatrix(matRes)
      setProposal(propRes.proposal)
      setDraftTitle(propRes.proposal?.title || '')
      setDraftSections(propRes.proposal?.sections || [])
      setIsDirty(false)
      setAudit(audRes)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const handleGenerateMatrix = async (useAi) => {
    setBusyAction('matrix')
    setError('')
    setMessage('')
    try {
      const res = await api.generateCompliance(projectId, useAi)
      setMatrix(res)
      setMessage(
        useAi
          ? 'Compliance matrix evaluated with AI.'
          : 'Compliance matrix synced from extracted requirements and evidence.'
      )
      if (onDataChanged) onDataChanged()
    } catch (err) {
      if (isMissingGeminiKeyError(err)) {
        if (onRefreshAiStatus) onRefreshAiStatus()
      } else {
        setError(err.message)
      }
    } finally {
      setBusyAction('')
    }
  }

  const handleMatrixUpdate = async (itemId, updates) => {
    setError('')
    try {
      const res = await api.updateComplianceItem(projectId, itemId, updates)
      setMatrix(res)
      if (onDataChanged) onDataChanged()
    } catch (err) {
      setError(err.message)
    }
  }

  const handleGenerateProposal = async () => {
    setBusyAction('proposal')
    setError('')
    setMessage('')
    try {
      const res = await api.generateProposal(projectId)
      setProposal(res.proposal)
      setDraftTitle(res.proposal?.title || '')
      setDraftSections(res.proposal?.sections || [])
      setIsDirty(false)
      setActiveSectionIdx(0)
      setMessage(
        `Proposal v${res.proposal.version} generated. Review all [EVIDENCE GAP] markers before exporting.`
      )
      if (onDataChanged) onDataChanged()
    } catch (err) {
      if (isMissingGeminiKeyError(err)) {
        if (onRefreshAiStatus) onRefreshAiStatus()
      } else {
        setError(err.message)
      }
    } finally {
      setBusyAction('')
    }
  }

  const handleSaveProposal = async () => {
    if (!proposal) return
    setBusyAction('save-proposal')
    setError('')
    setMessage('')
    try {
      const res = await api.saveProposal(projectId, proposal.id, {
        title: draftTitle,
        sections: draftSections,
      })
      setProposal(res.proposal)
      setDraftSections(res.proposal.sections || [])
      setIsDirty(false)
      setMessage('Proposal edits saved cleanly.')
      if (onDataChanged) onDataChanged()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyAction('')
    }
  }

  const handleRunAudit = async () => {
    setBusyAction('audit')
    setError('')
    setMessage('')
    try {
      const res = await api.runAudit(projectId)
      setAudit(res)
      setMessage('Independent AI audit completed.')
      if (onDataChanged) onDataChanged()
    } catch (err) {
      if (isMissingGeminiKeyError(err)) {
        if (onRefreshAiStatus) onRefreshAiStatus()
      } else {
        setError(err.message)
      }
    } finally {
      setBusyAction('')
    }
  }

  const handleExport = async (kind, format) => {
    setBusyAction(`export-${kind}-${format}`)
    setError('')
    setMessage('')
    try {
      const filename =
        kind === 'proposal'
          ? await api.exportProposal(projectId, format)
          : await api.exportCompliance(projectId, format)
      setMessage(`Downloaded ${filename}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyAction('')
    }
  }

  const updateSectionContent = (index, value) => {
    setIsDirty(true)
    setDraftSections((prev) =>
      prev.map((sec, idx) =>
        idx === index
          ? {
              ...sec,
              content: value,
              has_evidence_gap: value.toUpperCase().includes('[EVIDENCE GAP'),
            }
          : sec
      )
    )
  }

  const jumpToSection = (idx) => {
    setActiveSectionIdx(idx)
    const el = document.getElementById(`editor-sec-${idx}`)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const filteredMatrixItems = useMemo(() => {
    const items = matrix?.items || []
    const q = matrixSearch.trim().toLowerCase()
    return items.filter((row) => {
      if (matrixFilter !== 'all' && row.status !== matrixFilter) return false
      if (q) {
        const hay = `${row.req_id} ${row.rfp_requirement} ${row.proposal_section || ''} ${row.evidence_ref || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [matrix, matrixSearch, matrixFilter])

  const score = audit?.readiness_score
  const coverage = matrix?.coverage_percent
  const gapSectionCount = draftSections.filter((s) => s.has_evidence_gap).length

  const ringColor =
    score >= 75 ? '#159B88' : score >= 50 ? '#F08A28' : '#C91832'
  const ringCircumference = 2 * Math.PI * 56
  const ringOffset =
    score !== null && score !== undefined
      ? ringCircumference * (1 - Math.min(100, Math.max(0, score)) / 100)
      : ringCircumference

  return (
    <div className="module-container mod-compliance">
      <AiConfigNotice
        aiStatus={aiStatus}
        capability="AI proposal drafting, matrix evaluation and independent auditing"
        onRefreshStatus={onRefreshAiStatus}
      />

      <div className="module-toolbar">
        <div className="module-kpis">
          <div className="kpi-chip kpi-yellow">
            <span className="kpi-value font-mono">
              {coverage !== null && coverage !== undefined ? `${coverage}%` : '—'}
            </span>
            <span className="kpi-label">Coverage</span>
          </div>
          <div className="kpi-chip">
            <span className="kpi-value font-mono">{proposal ? `v${proposal.version}` : '—'}</span>
            <span className="kpi-label">Proposal Draft</span>
          </div>
          <div className="kpi-chip kpi-teal">
            <span className="kpi-value font-mono">
              {score !== null && score !== undefined ? `${score}` : '—'}
            </span>
            <span className="kpi-label">Audit Readiness</span>
          </div>
        </div>

        <div className="subtab-row" role="tablist" aria-label="Compliance workspace tabs">
          {[
            ['matrix', 'Compliance Matrix'],
            ['proposal', 'Proposal Studio'],
            ['audit', 'Independent Audit'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activeTab === key}
              className={`subtab-btn ${activeTab === key ? 'subtab-active' : ''}`}
              onClick={() => setActiveTab(key)}
            >
              {activeTab === key && (
                <motion.span
                  layoutId="compliance-subtab-pill"
                  className="subtab-pill-bg"
                  transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                />
              )}
              <span className="subtab-label">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="status-banner status-error" role="alert">
          <IconAlert size={15} />
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div className="status-banner status-success" role="status">
          <IconShieldCheck size={15} />
          <span>{message}</span>
        </div>
      )}

      {loading ? (
        <div className="module-loading">
          <span className="loading-orb yellow" aria-hidden="true" />
          <span>Loading compliance studio...</span>
        </div>
      ) : activeTab === 'matrix' ? (
        <div className="tab-pane">
          <div className="pane-action-bar">
            <div className="action-btn-group">
              <button
                type="button"
                className="btn-module-action btn-yellow-accent"
                onClick={() => handleGenerateMatrix(Boolean(aiStatus?.configured))}
                disabled={Boolean(busyAction)}
              >
                <IconCompass size={16} />
                <span>
                  {busyAction === 'matrix'
                    ? 'Building Matrix...'
                    : aiStatus?.configured
                    ? 'Generate Matrix with AI'
                    : 'Sync Matrix from Requirements'}
                </span>
              </button>
              {aiStatus?.configured && (
                <button
                  type="button"
                  className="btn-ghost-dark"
                  onClick={() => handleGenerateMatrix(false)}
                  disabled={Boolean(busyAction)}
                >
                  Quick Sync (No AI)
                </button>
              )}
            </div>

            {matrix?.total > 0 && (
              <div className="export-btn-group">
                {['pdf', 'docx', 'csv'].map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    className="btn-export"
                    disabled={Boolean(busyAction)}
                    onClick={() => handleExport('compliance', fmt)}
                  >
                    <IconDownload size={14} />
                    <span>{fmt.toUpperCase()}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {!matrix?.items?.length ? (
            <div className="module-empty-state">
              <div className="empty-icon-ring yellow">
                <IconCompass size={26} />
              </div>
              <h3>No compliance matrix generated yet</h3>
              <p>
                Run RFP Intelligence to extract requirements, then generate your traceable
                compliance matrix with inline status tracking and DOCX/PDF/CSV exports.
              </p>
            </div>
          ) : (
            <>
              <div className="module-filter-bar">
                <div className="search-field">
                  <IconSearch size={15} className="search-icon" />
                  <input
                    type="search"
                    value={matrixSearch}
                    onChange={(e) => setMatrixSearch(e.target.value)}
                    placeholder="Filter matrix by Req ID, section or evidence..."
                    aria-label="Search compliance matrix"
                  />
                </div>
                <select
                  className="paper-select"
                  value={matrixFilter}
                  onChange={(e) => setMatrixFilter(e.target.value)}
                  aria-label="Filter by compliance status"
                >
                  <option value="all">All Statuses ({matrix.items.length})</option>
                  {COMPLIANCE_STATUSES.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>

              <div className="matrix-table-wrap">
                <table className="compliance-table">
                  <thead>
                    <tr>
                      <th>Req ID</th>
                      <th>RFP Requirement</th>
                      <th>Source</th>
                      <th>Proposal Section</th>
                      <th>Evidence Ref</th>
                      <th>Status</th>
                      <th>Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMatrixItems.map((row) => (
                      <tr key={row.id}>
                        <td><span className="code-badge font-mono">{row.req_id}</span></td>
                        <td className="td-req">{row.rfp_requirement}</td>
                        <td>
                          {row.source_ref ? (
                            <span className="source-ref-pill font-mono">{row.source_ref}</span>
                          ) : '—'}
                        </td>
                        <td>
                          <input
                            type="text"
                            className="table-input"
                            defaultValue={row.proposal_section || ''}
                            placeholder="e.g. Technical Approach"
                            onBlur={(e) => {
                              if (e.target.value !== (row.proposal_section || '')) {
                                handleMatrixUpdate(row.id, { proposal_section: e.target.value })
                              }
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            className={`table-input font-mono ${
                              (row.evidence_ref || '').includes('EVIDENCE GAP') ? 'input-gap' : ''
                            }`}
                            defaultValue={row.evidence_ref || ''}
                            placeholder="EV-01"
                            onBlur={(e) => {
                              if (e.target.value !== (row.evidence_ref || '')) {
                                handleMatrixUpdate(row.id, { evidence_ref: e.target.value })
                              }
                            }}
                          />
                        </td>
                        <td>
                          <select
                            className={`status-select st-${row.status.toLowerCase().replace(/\s+/g, '-')}`}
                            value={row.status}
                            onChange={(e) => handleMatrixUpdate(row.id, { status: e.target.value })}
                          >
                            {COMPLIANCE_STATUSES.map((st) => (
                              <option key={st} value={st}>{st}</option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="text"
                            className="table-input"
                            defaultValue={row.remarks || ''}
                            placeholder="Notes..."
                            onBlur={(e) => {
                              if (e.target.value !== (row.remarks || '')) {
                                handleMatrixUpdate(row.id, { remarks: e.target.value })
                              }
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : activeTab === 'proposal' ? (
        <div className="tab-pane">
          <div className="pane-action-bar">
            <div className="action-btn-group">
              <button
                type="button"
                className="btn-module-action btn-rfp-accent"
                onClick={handleGenerateProposal}
                disabled={Boolean(busyAction) || !hasRfpDoc || !aiStatus?.configured}
                title={!aiStatus?.configured ? 'Add GEMINI_API_KEY to backend/.env first' : undefined}
              >
                {busyAction === 'proposal' ? (
                  <>
                    <span className="btn-spinner" aria-hidden="true" />
                    <span>Drafting Proposal...</span>
                  </>
                ) : proposal ? (
                  <>
                    <IconRefresh size={15} />
                    <span>Regenerate Proposal</span>
                  </>
                ) : (
                  <>
                    <IconSpark size={15} />
                    <span>Generate Proposal with AI</span>
                  </>
                )}
              </button>
              {proposal && (
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={handleSaveProposal}
                  disabled={Boolean(busyAction)}
                >
                  {busyAction === 'save-proposal' ? 'Saving...' : 'Save Edits'}
                </button>
              )}
              {proposal && (
                <span className={`save-state-pill ${isDirty ? 'dirty' : 'saved'}`}>
                  <span className="save-dot" aria-hidden="true" />
                  {busyAction === 'save-proposal'
                    ? 'Saving...'
                    : isDirty
                    ? 'Unsaved edits'
                    : 'All edits saved'}
                </span>
              )}
            </div>

            {proposal && (
              <div className="export-btn-group">
                <button
                  type="button"
                  className="btn-export"
                  disabled={Boolean(busyAction)}
                  onClick={() => handleExport('proposal', 'docx')}
                >
                  <IconDownload size={14} />
                  <span>Proposal DOCX</span>
                </button>
                <button
                  type="button"
                  className="btn-export"
                  disabled={Boolean(busyAction)}
                  onClick={() => handleExport('proposal', 'pdf')}
                >
                  <IconDownload size={14} />
                  <span>Proposal PDF</span>
                </button>
              </div>
            )}
          </div>

          {!proposal ? (
            <div className="module-empty-state">
              <div className="empty-icon-ring rfp">
                <IconPen size={24} />
              </div>
              <h3>Editorial Proposal Studio is ready</h3>
              <p>
                Generate a structured 10-section proposal grounded strictly in your RFP
                requirements and verified company evidence. Missing facts are clearly tagged
                [EVIDENCE GAP] so nothing is fabricated.
              </p>
            </div>
          ) : (
            <div className="editorial-studio-layout">
              {/* Left Section Outline Rail */}
              <aside className="studio-outline-rail" aria-label="Proposal sections navigation">
                <span className="section-label">OUTLINE · {draftSections.length}</span>
                <nav>
                  {draftSections.map((sec, idx) => (
                    <button
                      key={`nav-${idx}`}
                      type="button"
                      className={`outline-item ${activeSectionIdx === idx ? 'active' : ''} ${
                        sec.has_evidence_gap ? 'has-gap' : ''
                      }`}
                      onClick={() => jumpToSection(idx)}
                    >
                      <span className="outline-num font-mono">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="outline-title">{sec.title}</span>
                      {sec.has_evidence_gap && <span className="outline-gap-dot" title="Contains [EVIDENCE GAP]" />}
                    </button>
                  ))}
                </nav>
              </aside>

              {/* Right Warm-Paper Manuscript Editor */}
              <div className="proposal-editor">
                <div className="proposal-meta-bar">
                  <div className="proposal-title-edit">
                    <label htmlFor="proposal-title-input">MANUSCRIPT TITLE</label>
                    <input
                      id="proposal-title-input"
                      type="text"
                      className="manuscript-title-input"
                      value={draftTitle}
                      onChange={(e) => {
                        setIsDirty(true)
                        setDraftTitle(e.target.value)
                      }}
                    />
                  </div>
                  <div className="proposal-meta-badges">
                    <span className="code-badge font-mono">v{proposal.version}</span>
                    {gapSectionCount > 0 && (
                      <span className="ev-gap-pill">
                        {gapSectionCount} section{gapSectionCount === 1 ? '' : 's'} with [EVIDENCE GAP]
                      </span>
                    )}
                    {audit?.readiness_score !== null && audit?.readiness_score !== undefined && (
                      <span className="ev-linked-tag font-mono">
                        Audit: {audit.readiness_score}/100
                      </span>
                    )}
                  </div>
                </div>

                <div className="proposal-sections-list">
                  {draftSections.map((sec, index) => (
                    <section
                      id={`editor-sec-${index}`}
                      key={`${sec.title}-${index}`}
                      className={`proposal-section-card ${sec.has_evidence_gap ? 'has-gap' : ''}`}
                      onFocus={() => setActiveSectionIdx(index)}
                    >
                      <div className="proposal-section-head">
                        <div>
                          <span className="section-index font-mono">
                            {String(index + 1).padStart(2, '0')}
                          </span>
                          <h4>{sec.title}</h4>
                        </div>
                        <div className="badge-cluster">
                          {(sec.source_refs || []).map((ref) => (
                            <span key={`s-${ref}`} className="source-ref-pill font-mono">
                              {ref}
                            </span>
                          ))}
                          {(sec.evidence_refs || []).map((ref) => (
                            <span key={`e-${ref}`} className="ev-chip font-mono">
                              {ref}
                            </span>
                          ))}
                          {sec.has_evidence_gap && (
                            <span className="ev-gap-pill">[EVIDENCE GAP]</span>
                          )}
                        </div>
                      </div>

                      <textarea
                        className="proposal-textarea"
                        rows={7}
                        value={sec.content}
                        aria-label={`Edit section ${sec.title}`}
                        onChange={(e) => updateSectionContent(index, e.target.value)}
                      />
                    </section>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="tab-pane">
          <div className="pane-action-bar">
            <button
              type="button"
              className="btn-module-action btn-teal-accent"
              onClick={handleRunAudit}
              disabled={Boolean(busyAction) || !proposal || !aiStatus?.configured}
              title={!aiStatus?.configured ? 'Add GEMINI_API_KEY to backend/.env first' : undefined}
            >
              {busyAction === 'audit' ? (
                <>
                  <span className="btn-spinner" aria-hidden="true" />
                  <span>Running Independent Audit...</span>
                </>
              ) : audit?.readiness_score !== null && audit?.readiness_score !== undefined ? (
                <>
                  <IconRefresh size={15} />
                  <span>Re-run Independent Audit</span>
                </>
              ) : (
                <>
                  <IconShieldCheck size={16} />
                  <span>Run Independent AI Audit</span>
                </>
              )}
            </button>
            <span className="muted-ink">
              Separate skeptical AI review checking claims, requirements, contradictions and gaps.
            </span>
          </div>

          {!proposal ? (
            <div className="module-empty-state">
              <div className="empty-icon-ring teal">
                <IconShieldCheck size={26} />
              </div>
              <h3>Generate a proposal first</h3>
              <p>
                The Independent AI Auditor evaluates your drafted proposal against raw RFP text
                and verified company evidence to catch unsupported claims and omissions.
              </p>
            </div>
          ) : audit?.readiness_score === null || audit?.readiness_score === undefined ? (
            <div className="module-empty-state">
              <div className="empty-icon-ring yellow">
                <IconCompass size={26} />
              </div>
              <h3>Proposal ready for independent review</h3>
              <p>
                Run the Independent AI Audit to receive a transparent readiness score, weighted
                breakdown and prioritized findings with source references.
              </p>
            </div>
          ) : (
            <div className="audit-dashboard">
              <div className="audit-score-panel">
                <div className="score-ring-card">
                  <div className="score-ring-svg-wrap">
                    <svg viewBox="0 0 140 140" className="score-ring-svg" aria-label={`Readiness score ${audit.readiness_score} out of 100`}>
                      <circle
                        cx="70"
                        cy="70"
                        r="56"
                        fill="none"
                        stroke="#e8dbd3"
                        strokeWidth="12"
                      />
                      <motion.circle
                        cx="70"
                        cy="70"
                        r="56"
                        fill="none"
                        stroke={ringColor}
                        strokeWidth="12"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        initial={{ strokeDashoffset: ringCircumference }}
                        animate={{ strokeDashoffset: ringOffset }}
                        transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
                        transform="rotate(-90 70 70)"
                      />
                    </svg>
                    <div className="score-ring-center">
                      <strong className="font-mono">{audit.readiness_score}</strong>
                      <span>/ 100</span>
                    </div>
                  </div>
                  <p className="audit-rationale">{audit.score_rationale}</p>
                </div>

                {audit.score_breakdown && (
                  <div className="breakdown-card">
                    <span className="section-label teal">WEIGHTED READINESS BREAKDOWN</span>
                    {[
                      ['Requirement Coverage (30%)', audit.score_breakdown.requirement_coverage, '#c91832'],
                      ['Evidence Support (30%)', audit.score_breakdown.evidence_support, '#159b88'],
                      ['Consistency & Accuracy (20%)', audit.score_breakdown.consistency_accuracy, '#f08a28'],
                      ['Completeness (20%)', audit.score_breakdown.completeness, '#d49d0d'],
                    ].map(([label, val, color]) => (
                      <div key={label} className="breakdown-row">
                        <div className="breakdown-label-row">
                          <span>{label}</span>
                          <strong className="font-mono">{val}%</strong>
                        </div>
                        <div className="breakdown-track">
                          <motion.div
                            className="breakdown-fill"
                            style={{ background: color }}
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: Math.min(1, Math.max(0, (val || 0) / 100)) }}
                            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="insight-items-grid">
                {(audit.findings || []).map((finding) => (
                  <article
                    key={finding.id}
                    className={`analysis-item-card severity-border-${finding.severity.toLowerCase()}`}
                  >
                    <div className="analysis-card-head">
                      <div className="badge-cluster">
                        <span className="code-badge font-mono">{finding.finding_code}</span>
                        <span className={`sev-badge sev-${finding.severity.toLowerCase()}`}>
                          {finding.severity}
                        </span>
                        <span className="cat-badge">
                          {finding.category.replace(/_/g, ' ')}
                        </span>
                      </div>
                      {finding.source_ref && (
                        <span className="source-ref-pill font-mono">{finding.source_ref}</span>
                      )}
                    </div>

                    <h4>{finding.title}</h4>
                    <p>{finding.explanation}</p>
                    {finding.proposal_section && (
                      <p className="analysis-detail-note">
                        <strong>Section:</strong> {finding.proposal_section}
                      </p>
                    )}
                    {finding.recommendation && (
                      <div className="mitigation-box">
                        <strong>Recommended Fix:</strong> {finding.recommendation}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
