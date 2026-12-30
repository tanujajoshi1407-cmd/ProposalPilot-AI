import { useEffect, useState, useCallback } from 'react'
import { motion } from 'framer-motion'
import { api } from '../../services/api'
import { isMissingGeminiKeyError } from '../../utils/aiErrors'
import AiConfigNotice from '../AiConfigNotice'
import DocumentUploadPanel from '../DocumentUploadPanel'
import { IconAlert, IconShieldCheck } from '../motion/Icons'

export default function EvidenceIntelligenceView({
  projectId,
  aiStatus,
  onRefreshAiStatus,
  onDataChanged,
  onSelectDocument,
}) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [mapping, setMapping] = useState(false)
  const [error, setError] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [editingItemId, setEditingItemId] = useState(null)
  const [editRefs, setEditRefs] = useState('')
  const [editStatus, setEditStatus] = useState('supported')
  const [editRationale, setEditRationale] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await api.getEvidence(projectId)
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

  const handleAutoMap = async () => {
    setMapping(true)
    setError('')
    try {
      const result = await api.mapEvidence(projectId)
      setData(result)
      if (onDataChanged) onDataChanged()
    } catch (err) {
      if (isMissingGeminiKeyError(err)) {
        if (onRefreshAiStatus) onRefreshAiStatus()
      } else {
        setError(err.message)
      }
    } finally {
      setMapping(false)
    }
  }

  const openManualEdit = (item) => {
    setEditingItemId(item.id)
    setEditRefs((item.evidence_refs || []).join(', '))
    setEditStatus(item.status === 'pending' ? 'supported' : item.status)
    setEditRationale(item.rationale || '')
  }

  const saveManualEdit = async (itemId) => {
    setError('')
    try {
      const refs = editRefs
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const result = await api.updateEvidenceLink(projectId, itemId, {
        evidence_refs: refs,
        status: editStatus,
        rationale: editRationale,
      })
      setData(result)
      setEditingItemId(null)
      if (onDataChanged) onDataChanged()
    } catch (err) {
      setError(err.message)
    }
  }

  const evidenceDocs = data?.evidence_documents || []
  const mappings = data?.mappings || []
  const allChunkRefs = evidenceDocs.flatMap((d) => d.chunk_refs || [])
  const filteredMappings =
    statusFilter === 'all' ? mappings : mappings.filter((m) => m.status === statusFilter)

  return (
    <div className="module-container mod-evidence">
      <AiConfigNotice
        aiStatus={aiStatus}
        capability="automated AI evidence mapping"
        onRefreshStatus={onRefreshAiStatus}
      />

      <div className="module-toolbar">
        <div className="module-kpis">
          <div className="kpi-chip kpi-teal">
            <span className="kpi-value font-mono">{data?.evidence_count || 0}</span>
            <span className="kpi-label">Evidence Files</span>
          </div>
          <div className="kpi-chip">
            <span className="kpi-value font-mono">{data?.status_counts?.supported || 0}</span>
            <span className="kpi-label">Supported</span>
          </div>
          <div className="kpi-chip kpi-high">
            <span className="kpi-value font-mono">{data?.gap_count || 0}</span>
            <span className="kpi-label">[EVIDENCE GAP]</span>
          </div>
        </div>

        <button
          type="button"
          className="btn-module-action btn-teal-accent"
          onClick={handleAutoMap}
          disabled={mapping || mappings.length === 0 || !aiStatus?.configured}
          title={!aiStatus?.configured ? 'Add GEMINI_API_KEY to backend/.env first' : undefined}
        >
          {mapping ? (
            <>
              <span className="btn-spinner" aria-hidden="true" />
              <span>Mapping Evidence...</span>
            </>
          ) : (
            <>
              <IconShieldCheck size={16} />
              <span>Auto-Map Evidence to RFP</span>
            </>
          )}
        </button>
      </div>

      {error && (
        <div className="status-banner status-error" role="alert">
          <IconAlert size={15} />
          <span>{error}</span>
        </div>
      )}

      <DocumentUploadPanel
        projectId={projectId}
        documents={evidenceDocs}
        defaultRole="evidence"
        compact
        title="Company Evidence Vault"
        subtitle="Upload company profiles, past project reports, certifications, financials and capability docs. Each file receives a traceable ID (EV-01, EV-02...)."
        onUploaded={() => {
          loadData()
          if (onDataChanged) onDataChanged()
        }}
        onDeleted={() => {
          loadData()
          if (onDataChanged) onDataChanged()
        }}
        onSelectDocument={onSelectDocument}
      />

      <div className="evidence-mapping-section">
        <div className="section-heading-inline">
          <div>
            <span className="section-label teal">TRACEABILITY GRAPH</span>
            <h3>Requirement ↔ Evidence Links</h3>
          </div>
          {allChunkRefs.length > 0 && (
            <div className="available-refs-strip">
              <span className="muted-ink">Vault IDs:</span>
              {allChunkRefs.slice(0, 12).map((ref) => (
                <span key={ref} className="ev-chip font-mono">{ref}</span>
              ))}
              {allChunkRefs.length > 12 && (
                <span className="muted-ink font-mono">+{allChunkRefs.length - 12}</span>
              )}
            </div>
          )}
        </div>

        {mappings.length > 0 && (
          <div className="filter-pill-row" role="tablist" aria-label="Filter evidence links by status">
            {[
              ['all', 'All Links', mappings.length],
              ['supported', 'Supported', data?.status_counts?.supported || 0],
              ['partial', 'Partial', data?.status_counts?.partial || 0],
              ['gap', '[EVIDENCE GAP]', data?.gap_count || 0],
              ['pending', 'Pending', data?.status_counts?.pending || 0],
            ].map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={statusFilter === key}
                className={`filter-pill ${statusFilter === key ? 'active-pill-teal' : ''}`}
                onClick={() => setStatusFilter(key)}
              >
                {label} <span className="pill-count font-mono">{count}</span>
              </button>
            ))}
          </div>
        )}

        {loading ? (
          <div className="module-loading">
            <span className="loading-orb teal" aria-hidden="true" />
            <span>Loading evidence traceability...</span>
          </div>
        ) : mappings.length === 0 ? (
          <div className="module-empty-state">
            <div className="empty-icon-ring teal">
              <IconShieldCheck size={26} />
            </div>
            <h3>No RFP requirements extracted yet</h3>
            <p>
              Run RFP Intelligence first so ProposalPilot AI can connect your company
              evidence (EV-01, EV-02...) against every mandatory requirement and surface
              any [EVIDENCE GAP].
            </p>
          </div>
        ) : (
          <div className="mapping-list">
            {filteredMappings.map((item, idx) => (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(idx * 0.02, 0.2), duration: 0.28 }}
                className={`mapping-row mapping-${item.status}`}
              >
                <div className="mapping-row-main">
                  <div className="badge-cluster">
                    <span className="code-badge font-mono">{item.item_code}</span>
                    {item.source_ref && (
                      <span className="source-ref-pill font-mono">{item.source_ref}</span>
                    )}
                    {item.mandatory && <span className="mandatory-badge">Mandatory</span>}
                    <span className={`ev-status-pill ev-status-${item.status}`}>
                      {item.status === 'gap'
                        ? '[EVIDENCE GAP]'
                        : item.status === 'supported'
                        ? 'Supported'
                        : item.status === 'partial'
                        ? 'Partial'
                        : 'Pending'}
                    </span>
                  </div>

                  <h4>{item.title}</h4>
                  <p>{item.description}</p>

                  {/* Visual Connection Rail */}
                  <div className="ev-connector-rail">
                    <span className="connector-node font-mono">{item.item_code}</span>
                    <span className={`connector-wire wire-${item.status}`} aria-hidden="true" />
                    {item.evidence_refs?.length > 0 ? (
                      <div className="ev-ref-chips">
                        {item.evidence_refs.map((ref) => (
                          <span key={ref} className="ev-chip font-mono">{ref}</span>
                        ))}
                      </div>
                    ) : item.status === 'gap' ? (
                      <span className="ev-gap-pill">NO PROOF LINKED</span>
                    ) : (
                      <span className="muted-ink">Unlinked</span>
                    )}
                  </div>

                  {item.status === 'gap' && !item.evidence_refs?.length && (
                    <div className="ev-gap-callout">
                      <IconAlert size={14} />
                      <span>
                        [EVIDENCE GAP] No verified company proof linked yet. Upload supporting proof or link manually.
                      </span>
                    </div>
                  )}

                  {item.rationale && <p className="analysis-detail-note">{item.rationale}</p>}
                </div>

                <div className="mapping-row-actions">
                  {editingItemId === item.id ? (
                    <div className="inline-edit-box">
                      <label>Evidence IDs (comma separated)</label>
                      <input
                        type="text"
                        className="paper-input font-mono"
                        placeholder={allChunkRefs.slice(0, 2).join(', ') || 'EV-01'}
                        value={editRefs}
                        onChange={(e) => setEditRefs(e.target.value)}
                      />

                      <label>Status</label>
                      <select
                        className="paper-select"
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value)}
                      >
                        <option value="supported">Supported</option>
                        <option value="partial">Partial</option>
                        <option value="gap">[EVIDENCE GAP]</option>
                        <option value="pending">Pending</option>
                      </select>

                      <label>Notes</label>
                      <input
                        type="text"
                        className="paper-input"
                        placeholder="Add verification note..."
                        value={editRationale}
                        onChange={(e) => setEditRationale(e.target.value)}
                      />

                      <div className="inline-edit-buttons">
                        <button
                          type="button"
                          className="btn-primary-sm"
                          onClick={() => saveManualEdit(item.id)}
                        >
                          Save Link
                        </button>
                        <button
                          type="button"
                          className="btn-ghost-dark"
                          onClick={() => setEditingItemId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn-ghost-dark"
                      onClick={() => openManualEdit(item)}
                    >
                      Link Evidence
                    </button>
                  )}
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
