import { useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { api } from '../services/api'
import {
  IconAlert,
  IconArrowUpRight,
  IconDocument,
  IconShieldCheck,
  IconUpload,
} from './motion/Icons'

const EVIDENCE_CATEGORIES = [
  'Company Profile',
  'Past Project Report',
  'Certification',
  'Financial Document',
  'Technical Capability',
  'Past Performance',
  'Other Evidence',
]

function formatBytes(bytes) {
  if (!bytes) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function getFileTypeTag(name = '') {
  return name.toLowerCase().endsWith('.docx') ? 'DOCX' : 'PDF'
}

export default function DocumentUploadPanel({
  projectId,
  documents = [],
  defaultRole = 'rfp',
  onUploaded,
  onDeleted,
  onSelectDocument,
  compact = false,
  title = 'Upload Documents',
  subtitle = 'Upload RFP files (PDF / DOCX) or verified company evidence.',
}) {
  const inputRef = useRef(null)
  const [role, setRole] = useState(defaultRole)
  const [category, setCategory] = useState(EVIDENCE_CATEGORIES[0])
  const [selectedFile, setSelectedFile] = useState(null)
  const [isDragging, setIsDragging] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [statusMessage, setStatusMessage] = useState('')
  const [statusType, setStatusType] = useState('info')
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)

  const validateAndSetFile = (file) => {
    if (!file) return
    const lower = file.name.toLowerCase()
    if (!lower.endsWith('.pdf') && !lower.endsWith('.docx')) {
      setStatusType('error')
      setStatusMessage('Only PDF (.pdf) and Word (.docx) documents are supported.')
      return
    }
    if (file.size > 20 * 1024 * 1024) {
      setStatusType('error')
      setStatusMessage('File exceeds the 20 MB limit. Please compress or split the document.')
      return
    }
    setSelectedFile(file)
    setStatusMessage('')
    setProgress(0)
  }

  const handleFileChange = (event) => {
    const file = event.target.files?.[0]
    validateAndSetFile(file)
    event.target.value = ''
  }

  const handleDrop = (event) => {
    event.preventDefault()
    setIsDragging(false)
    const file = event.dataTransfer.files?.[0]
    validateAndSetFile(file)
  }

  const handleClearSelection = () => {
    setSelectedFile(null)
    setProgress(0)
    setStatusMessage('')
    if (inputRef.current) inputRef.current.value = ''
  }

  const handleUpload = async () => {
    if (!selectedFile) {
      setStatusType('error')
      setStatusMessage('Please select a PDF or DOCX document first.')
      return
    }

    setIsUploading(true)
    setProgress(6)
    setStatusType('info')
    setStatusMessage('Uploading and indexing page-by-page references...')

    try {
      const result = await api.uploadDocument({
        projectId,
        file: selectedFile,
        role,
        category: role === 'evidence' ? category : '',
        onProgress: (pct) => setProgress(pct),
      })

      setProgress(100)
      const isEmpty = result.document?.extraction_status === 'empty'
      setStatusType(isEmpty ? 'error' : 'success')
      setStatusMessage(
        isEmpty
          ? `Uploaded "${result.filename}", but no selectable text was found (it may be scanned or image-based).`
          : `Indexed "${result.filename}" — ${result.document?.chunk_count || 0} traceable reference sections ready.`
      )
      setSelectedFile(null)
      if (inputRef.current) inputRef.current.value = ''
      if (onUploaded) onUploaded(result)
    } catch (error) {
      setStatusType('error')
      setStatusMessage(error.message || 'Upload failed.')
      setProgress(0)
    } finally {
      setIsUploading(false)
    }
  }

  const handleDelete = async (docId) => {
    try {
      await api.deleteDocument(projectId, docId)
      setConfirmDeleteId(null)
      setStatusType('info')
      setStatusMessage('Document removed from this project space.')
      if (onDeleted) onDeleted(docId)
    } catch (error) {
      setStatusType('error')
      setStatusMessage(error.message || 'Failed to delete document.')
    }
  }

  const visibleDocs = compact
    ? documents.filter((d) => d.doc_role === defaultRole)
    : documents

  return (
    <div className={`upload-panel ${compact ? 'upload-panel-compact' : ''}`}>
      <div className="upload-panel-top">
        <div>
          <span className="section-label">
            {compact ? 'PROOF INTAKE' : 'STAGE 01 · INTAKE'}
          </span>
          <h3>{title}</h3>
          <p className="muted-ink">{subtitle}</p>
        </div>

        {!compact && (
          <div className="role-toggle" role="tablist" aria-label="Document type">
            <button
              type="button"
              role="tab"
              aria-selected={role === 'rfp'}
              className={`role-pill ${role === 'rfp' ? 'active-rfp' : ''}`}
              onClick={() => setRole('rfp')}
            >
              RFP Document
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={role === 'evidence'}
              className={`role-pill ${role === 'evidence' ? 'active-evidence' : ''}`}
              onClick={() => setRole('evidence')}
            >
              Company Evidence
            </button>
          </div>
        )}
      </div>

      {role === 'evidence' && (
        <div className="evidence-category-row">
          <label htmlFor={`ev-cat-${defaultRole}`}>Evidence Category</label>
          <select
            id={`ev-cat-${defaultRole}`}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="paper-select"
          >
            {EVIDENCE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      )}

      <div
        className={`dropzone ${isDragging ? 'dragging' : ''} ${
          isUploading ? 'processing' : ''
        } ${role === 'evidence' ? 'zone-ev' : 'zone-rfp'}`}
        onDragOver={(e) => {
          e.preventDefault()
          setIsDragging(true)
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
      >
        <span className="zone-corner tl" aria-hidden="true" />
        <span className="zone-corner tr" aria-hidden="true" />
        <span className="zone-corner bl" aria-hidden="true" />
        <span className="zone-corner br" aria-hidden="true" />

        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          hidden
          onChange={handleFileChange}
        />

        {!selectedFile ? (
          <div className="dropzone-empty">
            <div className="dropzone-lead">
              <div
                className={`dropzone-icon ${
                  role === 'evidence' ? 'icon-ev' : 'icon-rfp'
                }`}
                aria-hidden="true"
              >
                {role === 'rfp' ? <IconUpload size={20} /> : <IconShieldCheck size={20} />}
              </div>
              <div>
                <strong>
                  Drop your {role === 'rfp' ? 'RFP' : 'company evidence'} file here
                </strong>
                <span>
                  Accepts PDF &amp; DOCX up to 20 MB · Page references indexed automatically
                </span>
              </div>
            </div>

            <button
              type="button"
              className="btn-primary"
              onClick={() => inputRef.current?.click()}
            >
              Choose File
              <IconArrowUpRight size={14} />
            </button>
          </div>
        ) : (
          <motion.div
            className="selected-file-card"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <div className="selected-file-meta">
              <div
                className={`file-badge-square ${
                  getFileTypeTag(selectedFile.name) === 'DOCX' ? 'type-docx' : 'type-pdf'
                }`}
              >
                {getFileTypeTag(selectedFile.name)}
              </div>
              <div className="selected-file-text">
                <div className="selected-file-tags">
                  <span className={`doc-role-badge ${role === 'rfp' ? 'badge-rfp' : 'badge-ev'}`}>
                    {role === 'rfp' ? 'RFP' : category}
                  </span>
                  <span className="muted-ink font-mono">{formatBytes(selectedFile.size)}</span>
                </div>
                <strong>{selectedFile.name}</strong>
              </div>
            </div>

            <div className="selected-file-actions">
              <button
                type="button"
                className="btn-ghost-dark"
                disabled={isUploading}
                onClick={() => inputRef.current?.click()}
              >
                Replace
              </button>
              <button
                type="button"
                className="btn-ghost-dark"
                disabled={isUploading}
                onClick={handleClearSelection}
              >
                Remove
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={isUploading}
                onClick={handleUpload}
              >
                {isUploading ? `Indexing ${progress}%...` : 'Upload & Extract'}
                {!isUploading && <IconArrowUpRight size={14} />}
              </button>
            </div>
          </motion.div>
        )}

        {isUploading && (
          <div className="upload-progress-wrap">
            <div className="upload-progress-track" aria-label="Upload progress">
              <div
                className="upload-progress-bar"
                style={{ transform: `scaleX(${Math.max(0.08, progress / 100)})` }}
              />
            </div>
            <span className="upload-scan-label font-mono">
              {progress < 95 ? `UPLOADING · ${progress}%` : 'EXTRACTING & INDEXING PAGES...'}
            </span>
          </div>
        )}
      </div>

      <AnimatePresence>
        {statusMessage && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={`status-banner status-${statusType}`}
            role="status"
          >
            {statusType === 'error' && <IconAlert size={15} />}
            <span>{statusMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {visibleDocs.length > 0 && (
        <div className="doc-shelf">
          <div className="doc-shelf-header">
            <span>INDEXED DOCUMENTS ({visibleDocs.length})</span>
            <span className="muted-ink">Click any card to read extracted pages</span>
          </div>

          <div className="doc-card-list">
            {visibleDocs.map((doc) => {
              const isEv = doc.doc_role === 'evidence'
              return (
                <motion.div
                  key={doc.id}
                  layoutId={`doc-card-${doc.id}`}
                  className={`doc-item-card ${isEv ? 'doc-item-ev' : 'doc-item-rfp'}`}
                  whileHover={{ y: -4 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 22 }}
                  onClick={() => onSelectDocument && onSelectDocument(doc)}
                >
                  <div className="doc-item-top">
                    <span className={`doc-role-badge ${isEv ? 'badge-ev' : 'badge-rfp'}`}>
                      {isEv ? doc.evidence_code || 'EV' : 'RFP'}
                    </span>
                    <span className={`doc-type-chip type-${doc.file_type}`}>
                      <IconDocument size={11} />
                      <span>{doc.file_type?.toUpperCase()}</span>
                    </span>
                  </div>

                  <strong className="doc-item-name" title={doc.original_filename}>
                    {doc.original_filename}
                  </strong>

                  <div className="doc-item-meta font-mono">
                    <span>
                      {doc.page_count || 0} {doc.file_type === 'pdf' ? 'PG' : 'SEC'}
                    </span>
                    <span>·</span>
                    <span>{doc.word_count || 0} WORDS</span>
                  </div>

                  {doc.extraction_status === 'empty' && (
                    <span className="doc-warning-tag">No selectable text</span>
                  )}

                  <div className="doc-item-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="btn-link-dark"
                      onClick={() => onSelectDocument && onSelectDocument(doc)}
                    >
                      Preview
                      <IconArrowUpRight size={12} />
                    </button>

                    {confirmDeleteId === doc.id ? (
                      <div className="confirm-delete-row">
                        <button
                          type="button"
                          className="btn-danger-sm"
                          onClick={() => handleDelete(doc.id)}
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          className="btn-link-dark"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn-link-muted"
                        onClick={() => setConfirmDeleteId(doc.id)}
                        aria-label={`Remove ${doc.original_filename}`}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </motion.div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
