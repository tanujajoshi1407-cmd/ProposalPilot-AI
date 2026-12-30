import { useState, useEffect, useCallback, useRef } from 'react'
import { motion, AnimatePresence, MotionConfig } from 'framer-motion'
import { api } from './services/api'
import {
  useGlobalScrollParallax,
  usePointerParallax,
} from './hooks/useParallax'
import {
  MagneticButton,
  ScrollProgressRail,
  TiltCard3D,
} from './components/motion/MotionPrimitives'
import {
  IconArrowUpRight,
  IconClose,
  IconCompass,
  IconPen,
  IconPlus,
  IconRadar,
  IconShieldCheck,
  IconSpark,
} from './components/motion/Icons'
import HeroExperience from './components/HeroExperience'
import IntelligenceShowcase from './components/IntelligenceShowcase'
import DocumentUploadPanel from './components/DocumentUploadPanel'
import InsightBookModal from './components/InsightBookModal'
import RfpIntelligenceView from './components/modules/RfpIntelligenceView'
import RiskRadarView from './components/modules/RiskRadarView'
import EvidenceIntelligenceView from './components/modules/EvidenceIntelligenceView'
import ComplianceScoreView from './components/modules/ComplianceScoreView'
import './styles/workspace.css'
import './styles/modules.css'

const INSIGHT_META = {
  rfp: {
    eyebrow: '01 / INTELLIGENCE',
    title: 'RFP Intelligence',
    subtitle: 'Understand every requirement, deadline and clause.',
    color: '#F16B78',
    Icon: IconSpark,
    cardClass: 'rfp-card',
  },
  risk: {
    eyebrow: '02 / RISK RADAR',
    title: 'Risk Radar',
    subtitle: 'Spot ambiguous clauses, strict gates and hidden risks.',
    color: '#F08A28',
    Icon: IconRadar,
    cardClass: 'risk-card',
  },
  evidence: {
    eyebrow: '03 / EVIDENCE',
    title: 'Evidence Intelligence',
    subtitle: 'Connect verified company proof with requirements.',
    color: '#159B88',
    Icon: IconShieldCheck,
    cardClass: 'evidence-card',
  },
  compliance: {
    eyebrow: '04 / READINESS',
    title: 'Compliance Score',
    subtitle: 'Compliance matrix, editorial proposal studio and independent audit.',
    color: '#F5C842',
    Icon: IconCompass,
    cardClass: 'compliance-card',
  },
}

function Workspace() {
  useGlobalScrollParallax()
  const canvasRef = useRef(null)
  usePointerParallax(canvasRef, { damping: 0.065 })

  const [projects, setProjects] = useState([])
  const [activeProjectId, setActiveProjectId] = useState(null)
  const [activeProject, setActiveProject] = useState(null)
  const [documents, setDocuments] = useState([])
  const [hoveredFolderId, setHoveredFolderId] = useState(null)
  const [isWorkspaceOpen, setIsWorkspaceOpen] = useState(false)
  const [activeInsight, setActiveInsight] = useState(null)
  const [previewDoc, setPreviewDoc] = useState(null)

  const [backendStatus, setBackendStatus] = useState('checking')
  const [aiStatus, setAiStatus] = useState({ configured: false, model: '', message: '' })
  const [globalError, setGlobalError] = useState('')

  const [showNewProjectForm, setShowNewProjectForm] = useState(false)
  const [newProjectName, setNewProjectName] = useState('')
  const [newProjectClient, setNewProjectClient] = useState('')
  const [isCreatingProject, setIsCreatingProject] = useState(false)

  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [editProjectName, setEditProjectName] = useState('')
  const [editProjectClient, setEditProjectClient] = useState('')

  const loadWorkspaceBootstrap = useCallback(async () => {
    const maxAttempts = 3
    let lastError = null

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const [health, projectsRes] = await Promise.all([api.getHealth(), api.listProjects()])
        setBackendStatus('online')
        setAiStatus({
          configured: Boolean(health.ai_configured),
          model: health.ai_model || '',
          message: health.ai_message || '',
        })
        const list = projectsRes.projects || []
        setProjects(list)
        setGlobalError('')
        return list
      } catch (err) {
        lastError = err
        // Render free-tier cold starts can drop the first connection; retry idempotent boot reads.
        if (attempt < maxAttempts && !err?.status) {
          setBackendStatus('waking')
          await new Promise((resolve) => setTimeout(resolve, attempt * 2000))
          continue
        }
        break
      }
    }

    setBackendStatus('offline')
    setGlobalError(lastError?.message || `Backend server is unreachable at ${api.baseUrl}.`)
    return []
  }, [])

  const refreshAiStatus = useCallback(async () => {
    try {
      const status = await api.getAiStatus()
      setBackendStatus('online')
      setAiStatus({
        configured: Boolean(status.configured),
        model: status.model || '',
        message: status.message || '',
      })
      return status
    } catch {
      return null
    }
  }, [])

  const refreshProjectData = useCallback(async (projectId) => {
    if (!projectId) return
    try {
      const [projectRes, docsRes] = await Promise.all([
        api.getProject(projectId),
        api.listDocuments(projectId),
      ])
      setActiveProject(projectRes)
      setDocuments(docsRes.documents || [])
      setProjects((prev) =>
        prev.map((p) => (p.id === projectRes.id ? projectRes : p))
      )
    } catch (err) {
      setGlobalError(err.message)
    }
  }, [])

  useEffect(() => {
    loadWorkspaceBootstrap()
  }, [loadWorkspaceBootstrap])

  // Keyboard accessibility: Escape closes top-most overlay cleanly
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return
      if (activeInsight) return // handled inside InsightBookModal
      if (previewDoc) {
        setPreviewDoc(null)
      } else if (showNewProjectForm) {
        setShowNewProjectForm(false)
      } else if (isWorkspaceOpen) {
        setIsWorkspaceOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeInsight, previewDoc, showNewProjectForm, isWorkspaceOpen])

  const scrollToSection = (id) => {
    const el = document.getElementById(id)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const openProjectWorkspace = async (project) => {
    setHoveredFolderId(null)
    setActiveProjectId(project.id)
    setActiveProject(project)
    setEditProjectName(project.name)
    setEditProjectClient(project.client_name || '')
    setIsEditingTitle(false)
    setIsWorkspaceOpen(true)
    await refreshProjectData(project.id)
  }

  const closeProjectWorkspace = () => {
    setActiveInsight(null)
    setPreviewDoc(null)
    setIsWorkspaceOpen(false)
  }

  const handleCreateProject = async (event) => {
    event.preventDefault()
    if (!newProjectName.trim()) return
    setIsCreatingProject(true)
    setGlobalError('')
    try {
      const created = await api.createProject({
        name: newProjectName.trim(),
        client_name: newProjectClient.trim(),
        description: '',
      })
      setProjects((prev) => [created, ...prev])
      setNewProjectName('')
      setNewProjectClient('')
      setShowNewProjectForm(false)
      await openProjectWorkspace(created)
    } catch (err) {
      setGlobalError(err.message)
    } finally {
      setIsCreatingProject(false)
    }
  }

  const handleSaveProjectMeta = async () => {
    if (!activeProject || !editProjectName.trim()) return
    try {
      const updated = await api.updateProject(activeProject.id, {
        name: editProjectName.trim(),
        client_name: editProjectClient.trim(),
      })
      setActiveProject(updated)
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      setIsEditingTitle(false)
    } catch (err) {
      setGlobalError(err.message)
    }
  }

  const handleDocumentUploaded = async () => {
    if (activeProjectId) {
      await refreshProjectData(activeProjectId)
    }
  }

  const handleDocumentDeleted = async (docId) => {
    if (previewDoc?.id === docId) setPreviewDoc(null)
    if (activeProjectId) {
      await refreshProjectData(activeProjectId)
    }
  }

  const stats = activeProject?.stats || {}
  const hasRfpDoc = (stats.rfp_documents || 0) > 0 || documents.some((d) => d.doc_role === 'rfp')

  const getCardMetric = (key) => {
    if (key === 'rfp') {
      return stats.requirements > 0
        ? `${stats.requirements} extracted`
        : hasRfpDoc
        ? 'Ready to analyze'
        : 'Upload RFP'
    }
    if (key === 'risk') {
      return stats.risks > 0
        ? `${stats.risks} risk${stats.risks === 1 ? '' : 's'} · ${stats.high_risks || 0} high`
        : hasRfpDoc
        ? 'Ready to scan'
        : 'Waiting for RFP'
    }
    if (key === 'evidence') {
      if (stats.evidence_gaps > 0) return `${stats.evidence_gaps} gap${stats.evidence_gaps === 1 ? '' : 's'}`
      return stats.evidence_documents > 0
        ? `${stats.evidence_documents} proof file${stats.evidence_documents === 1 ? '' : 's'}`
        : 'Add proof'
    }
    if (stats.readiness_score !== null && stats.readiness_score !== undefined) {
      return `Score ${stats.readiness_score}/100`
    }
    if (stats.compliance_percent !== null && stats.compliance_percent !== undefined) {
      return `${stats.compliance_percent}% coverage`
    }
    return stats.proposal_version ? `Draft v${stats.proposal_version}` : 'Matrix · Audit'
  }

  const renderActiveModule = () => {
    if (!activeInsight || !activeProjectId) return null
    if (activeInsight === 'rfp') {
      return (
        <RfpIntelligenceView
          projectId={activeProjectId}
          hasRfpDoc={hasRfpDoc}
          aiStatus={aiStatus}
          onRefreshAiStatus={refreshAiStatus}
          onDataChanged={() => refreshProjectData(activeProjectId)}
        />
      )
    }
    if (activeInsight === 'risk') {
      return (
        <RiskRadarView
          projectId={activeProjectId}
          hasRfpDoc={hasRfpDoc}
          aiStatus={aiStatus}
          onRefreshAiStatus={refreshAiStatus}
          onDataChanged={() => refreshProjectData(activeProjectId)}
        />
      )
    }
    if (activeInsight === 'evidence') {
      return (
        <EvidenceIntelligenceView
          projectId={activeProjectId}
          aiStatus={aiStatus}
          onRefreshAiStatus={refreshAiStatus}
          onDataChanged={() => refreshProjectData(activeProjectId)}
          onSelectDocument={(doc) => {
            setActiveInsight(null)
            setPreviewDoc(doc)
          }}
        />
      )
    }
    return (
      <ComplianceScoreView
        projectId={activeProjectId}
        hasRfpDoc={hasRfpDoc}
        aiStatus={aiStatus}
        onRefreshAiStatus={refreshAiStatus}
        onDataChanged={() => refreshProjectData(activeProjectId)}
      />
    )
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        <a href="#workspace" className="skip-link">Skip to workspace</a>
        <ScrollProgressRail />

        {/* Floating Glass Navigation Header */}
        <header className="floating-nav" role="banner">
          <div className="floating-nav-inner">
            <button
              type="button"
              className="brand-link"
              onClick={() => scrollToSection('hero')}
              aria-label="ProposalPilot AI Home"
            >
              <span className="brand-mark" aria-hidden="true">
                <span className="brand-mark-inner">P</span>
              </span>
              <span className="brand-text">
                ProposalPilot<span className="brand-ai"> AI</span>
              </span>
            </button>

            <nav className="nav-links" aria-label="Primary navigation">
              <button type="button" className="nav-link-btn" onClick={() => scrollToSection('hero')}>
                Overview
              </button>
              <button type="button" className="nav-link-btn" onClick={() => scrollToSection('workspace')}>
                Workspace
              </button>
              <button type="button" className="nav-link-btn" onClick={() => scrollToSection('intelligence')}>
                Intelligence
              </button>
            </nav>

            <div className="nav-actions">
              <div className="header-status" title={aiStatus.message || 'Backend connection status'}>
                <span
                  className={`status-dot ${
                    backendStatus === 'offline'
                      ? 'dot-offline'
                      : aiStatus.configured
                      ? 'dot-ai'
                      : 'dot-partial'
                  }`}
                />
                <span className="status-label">
                  {backendStatus === 'checking'
                    ? 'Connecting...'
                    : backendStatus === 'waking'
                    ? 'Waking backend...'
                    : backendStatus === 'offline'
                    ? 'Backend Offline'
                    : aiStatus.configured
                    ? aiStatus.model || 'Gemini Ready'
                    : 'Add API Key'}
                </span>
              </div>

              <MagneticButton
                className="nav-new-btn"
                strength={0.22}
                aria-label="Create new project"
                onClick={() => setShowNewProjectForm(true)}
              >
                <IconPlus size={15} />
                <span>New Space</span>
              </MagneticButton>
            </div>
          </div>
        </header>

        {/* Global Offline Banner */}
        {globalError && backendStatus === 'offline' && (
          <div className="global-offline-banner" role="alert">
            <span>{globalError}</span>
            <button type="button" onClick={loadWorkspaceBootstrap}>
              Retry Connection
            </button>
          </div>
        )}

        <main>
          {/* Full-Screen Cinematic Parallax Hero */}
          <HeroExperience
            projectCount={projects.length}
            aiStatus={aiStatus}
            onEnterWorkspace={() => scrollToSection('workspace')}
            onExploreIntelligence={() => scrollToSection('intelligence')}
          />

          {/* Spatial Workspace — The Signature Floating Moodboard */}
          <section
            id="workspace"
            className={`spatial-section ${isWorkspaceOpen ? 'canvas-receded' : ''}`}
            aria-labelledby="spatial-heading"
          >
            <div className="spatial-inner">
              <div className="spatial-header-row">
                <div>
                  <p className="eyebrow">SPATIAL WORKSPACE</p>
                  <h2 id="spatial-heading">
                    Your project canvas, <br />
                    <span>alive with context.</span>
                  </h2>
                </div>
                <div className="spatial-counter-block">
                  <span className="counter-num font-mono">
                    {String(projects.length).padStart(2, '0')}
                  </span>
                  <span className="counter-label">
                    ACTIVE SPACE{projects.length === 1 ? '' : 'S'}
                  </span>
                </div>
              </div>

              <div
                ref={canvasRef}
                className="spatial-canvas"
                aria-label="Floating project folders canvas"
              >
                <div className="canvas-spotlight" aria-hidden="true" />
                <div className="canvas-dot-grid" aria-hidden="true" />
                <div className="canvas-orbit orbit-one" aria-hidden="true" />
                <div className="canvas-orbit orbit-two" aria-hidden="true" />
                <div className="canvas-orbit orbit-three" aria-hidden="true" />

                <motion.div
                  className="floating-note"
                  animate={{ y: [0, -10, 0], rotate: [-4, -1.5, -4] }}
                  transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
                  aria-hidden="true"
                >
                  <span className="note-pin" />
                  <span className="note-spark"><IconSpark size={18} /></span>
                  <p>
                    Ideas become
                    <br />
                    opportunities.
                  </p>
                </motion.div>

                <div className="folder-stage">
                  {projects.map((project, index) => {
                    const isOpen = hoveredFolderId === project.id
                    const isDimmed = hoveredFolderId !== null && hoveredFolderId !== project.id
                    const totalDocs =
                      (project.stats?.rfp_documents || 0) +
                      (project.stats?.evidence_documents || 0)
                    const tilt = index % 3 === 0 ? -2.2 : index % 3 === 1 ? 1.4 : -0.8
                    const floatDelay = index * 0.45

                    return (
                      <motion.div
                        key={project.id}
                        className={`folder-group ${isDimmed ? 'folder-dimmed' : ''}`}
                        initial="closed"
                        animate={isOpen ? 'open' : 'closed'}
                        onHoverStart={() => setHoveredFolderId(project.id)}
                        onHoverEnd={() =>
                          setHoveredFolderId((prev) => (prev === project.id ? null : prev))
                        }
                        style={{
                          zIndex: isOpen ? 14 : 4,
                          '--float-delay': `${floatDelay}s`,
                        }}
                      >
                        <motion.div
                          className="fan-document fan-doc-one"
                          variants={{
                            closed: { x: 0, y: 0, rotate: 0, scale: 0.72, opacity: 0 },
                            open: { x: -132, y: -152, rotate: -14, scale: 1, opacity: 1 },
                          }}
                          transition={{ type: 'spring', stiffness: 195, damping: 18 }}
                        >
                          <span className="fan-kicker">RFP</span>
                          <span className="fan-big">{project.stats?.requirements || 0}</span>
                          <small>Requirements</small>
                        </motion.div>

                        <motion.div
                          className="fan-document fan-doc-two"
                          variants={{
                            closed: { x: 0, y: 0, rotate: 0, scale: 0.72, opacity: 0 },
                            open: { x: 0, y: -178, rotate: 0, scale: 1, opacity: 1 },
                          }}
                          transition={{ type: 'spring', stiffness: 195, damping: 18 }}
                        >
                          <span className="fan-kicker">RADAR</span>
                          <span className="fan-big">{project.stats?.risks || 0}</span>
                          <small>Risks Flagged</small>
                        </motion.div>

                        <motion.div
                          className="fan-document fan-doc-three"
                          variants={{
                            closed: { x: 0, y: 0, rotate: 0, scale: 0.72, opacity: 0 },
                            open: { x: 132, y: -152, rotate: 14, scale: 1, opacity: 1 },
                          }}
                          transition={{ type: 'spring', stiffness: 195, damping: 18 }}
                        >
                          <span className="fan-kicker">PROOF</span>
                          <span className="fan-big">{project.stats?.evidence_documents || 0}</span>
                          <small>Evidence Files</small>
                        </motion.div>

                        <motion.button
                          type="button"
                          className="main-folder"
                          onClick={() => openProjectWorkspace(project)}
                          aria-label={`Open project ${project.name}`}
                          variants={{
                            closed: { y: 0, scale: 1, rotate: tilt },
                            open: { y: 12, scale: 1.06, rotate: 0 },
                          }}
                          transition={{ type: 'spring', stiffness: 210, damping: 16 }}
                        >
                          <span className="folder-back" aria-hidden="true" />
                          <span className="folder-paper-peek" aria-hidden="true" />
                          <span className="folder-front">
                            <span className="folder-top-row">
                              <span className="folder-index font-mono">
                                {String(project.id).padStart(2, '0')}
                              </span>
                              <span className="folder-open-arrow">
                                <IconArrowUpRight size={14} />
                              </span>
                            </span>
                            <span className="folder-label">{project.name}</span>
                            {project.client_name && (
                              <span className="folder-client">{project.client_name}</span>
                            )}
                            <span className="folder-meta-bar">
                              <span>{totalDocs} DOC{totalDocs === 1 ? '' : 'S'}</span>
                              {project.stats?.readiness_score !== null &&
                                project.stats?.readiness_score !== undefined && (
                                  <span className="folder-score-pill">
                                    {project.stats.readiness_score}/100
                                  </span>
                                )}
                            </span>
                          </span>
                        </motion.button>
                      </motion.div>
                    )
                  })}

                  <motion.button
                    type="button"
                    className="new-folder-trigger"
                    whileHover={{ y: -8, scale: 1.03 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => setShowNewProjectForm(true)}
                  >
                    <span className="new-folder-plus">
                      <IconPlus size={26} />
                    </span>
                    <span className="new-folder-label">NEW PROJECT</span>
                    <small>Create isolated space</small>
                  </motion.button>
                </div>

                {projects.length === 0 && backendStatus === 'online' && (
                  <div className="canvas-empty-note">
                    Start by creating your first RFP workspace folder above.
                  </div>
                )}

                <div className="canvas-hint">
                  HOVER A FOLDER TO FAN DOCUMENTS · CLICK TO EXPAND WORKSPACE
                </div>
              </div>
            </div>
          </section>

          {/* Four Integrated Engines Showcase Band */}
          <IntelligenceShowcase
            onJumpToWorkspace={() => scrollToSection('workspace')}
          />
        </main>

        <footer className="site-footer">
          <div className="site-footer-inner">
            <div className="footer-brand">
              <span className="brand-mark small" aria-hidden="true">
                <span className="brand-mark-inner">P</span>
              </span>
              <div>
                <strong>ProposalPilot AI</strong>
                <span>Intelligence in Motion · Traceable RFP Automation</span>
              </div>
            </div>
            <div className="footer-meta">
              <span>{backendStatus === 'online' ? 'Connected to FastAPI' : 'Local Studio UI'}</span>
              <span>·</span>
              <span>All claims stay evidence-grounded</span>
            </div>
          </div>
        </footer>

        {/* Create New Project Modal */}
        <AnimatePresence>
          {showNewProjectForm && (
            <motion.div
              className="mini-modal-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowNewProjectForm(false)}
            >
              <motion.form
                className="mini-modal-card"
                onSubmit={handleCreateProject}
                initial={{ y: 28, opacity: 0, scale: 0.95 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: 18, opacity: 0, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mini-modal-top">
                  <span className="eyebrow paper-eyebrow">NEW PROJECT SPACE</span>
                  <button
                    type="button"
                    className="sheet-close sm"
                    aria-label="Close create project dialog"
                    onClick={() => setShowNewProjectForm(false)}
                  >
                    <IconClose size={15} />
                  </button>
                </div>

                <h3>Create a Proposal Workspace</h3>
                <p className="muted-ink">
                  Each space isolates your RFP uploads, extracted page chunks,
                  evidence IDs, drafts and audit history.
                </p>

                <label htmlFor="new-proj-name">Project Name</label>
                <input
                  id="new-proj-name"
                  type="text"
                  className="paper-input"
                  placeholder="e.g. City Portal Redesign RFP"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  required
                  autoFocus
                />

                <label htmlFor="new-proj-client">Client / Issuer (optional)</label>
                <input
                  id="new-proj-client"
                  type="text"
                  className="paper-input"
                  placeholder="e.g. Municipal IT Department"
                  value={newProjectClient}
                  onChange={(e) => setNewProjectClient(e.target.value)}
                />

                <div className="mini-modal-actions">
                  <button
                    type="button"
                    className="btn-ghost-dark"
                    onClick={() => setShowNewProjectForm(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn-primary" disabled={isCreatingProject}>
                    {isCreatingProject ? 'Creating...' : 'Create Workspace'}
                    <IconArrowUpRight size={15} />
                  </button>
                </div>
              </motion.form>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Expanding Warm Paper Project Workspace Sheet */}
        <AnimatePresence>
          {isWorkspaceOpen && activeProject && (
            <>
              <motion.div
                className="sheet-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
                onClick={closeProjectWorkspace}
              />

              <motion.div
                className="project-sheet"
                role="dialog"
                aria-modal="true"
                aria-label={`${activeProject.name} workspace`}
                initial={{ y: '100%', opacity: 0.7 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: '100%', opacity: 0.6 }}
                transition={{ type: 'spring', stiffness: 110, damping: 23 }}
              >
                <div className="sheet-inner">
                  <div className="sheet-handle" aria-hidden="true" />

                  <div className="sheet-header">
                    <div className="sheet-title-block">
                      <span className="eyebrow paper-eyebrow">
                        PROPOSALPILOT · SPACE {String(activeProject.id).padStart(2, '0')}
                        {activeProject.client_name ? ` · ${activeProject.client_name.toUpperCase()}` : ''}
                      </span>

                      {isEditingTitle ? (
                        <div className="inline-title-editor">
                          <input
                            type="text"
                            className="paper-input title-edit-input"
                            value={editProjectName}
                            onChange={(e) => setEditProjectName(e.target.value)}
                            aria-label="Project name"
                          />
                          <input
                            type="text"
                            className="paper-input"
                            placeholder="Client name"
                            value={editProjectClient}
                            onChange={(e) => setEditProjectClient(e.target.value)}
                            aria-label="Client name"
                          />
                          <button type="button" className="btn-primary-sm" onClick={handleSaveProjectMeta}>
                            Save
                          </button>
                          <button
                            type="button"
                            className="btn-ghost-dark"
                            onClick={() => setIsEditingTitle(false)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="sheet-title-row">
                          <h3>{activeProject.name}</h3>
                          <button
                            type="button"
                            className="btn-edit-inline"
                            onClick={() => {
                              setEditProjectName(activeProject.name)
                              setEditProjectClient(activeProject.client_name || '')
                              setIsEditingTitle(true)
                            }}
                          >
                            <IconPen size={13} />
                            <span>Rename</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      className="sheet-close"
                      onClick={closeProjectWorkspace}
                      aria-label="Close project workspace"
                    >
                      <IconClose size={17} />
                    </button>
                  </div>

                  {/* Live Project Pulse Ribbon */}
                  <div className="sheet-pulse-strip">
                    <div className="pulse-cell">
                      <strong className="font-mono">{stats.rfp_documents || 0}</strong>
                      <span>RFP Files</span>
                    </div>
                    <div className="pulse-cell">
                      <strong className="font-mono">{stats.requirements || 0}</strong>
                      <span>Requirements</span>
                    </div>
                    <div className="pulse-cell">
                      <strong className="font-mono">{stats.risks || 0}</strong>
                      <span>Risks</span>
                    </div>
                    <div className="pulse-cell">
                      <strong className="font-mono">{stats.evidence_documents || 0}</strong>
                      <span>Evidence Docs</span>
                    </div>
                    <div className="pulse-cell pulse-accent">
                      <strong className="font-mono">
                        {stats.readiness_score !== null && stats.readiness_score !== undefined
                          ? `${stats.readiness_score}%`
                          : '—'}
                      </strong>
                      <span>Readiness</span>
                    </div>
                  </div>

                  {/* Intelligent Document Upload Intake */}
                  <DocumentUploadPanel
                    projectId={activeProject.id}
                    documents={documents}
                    defaultRole="rfp"
                    title="Intelligent Document Intake"
                    subtitle="Upload your RFP (PDF/DOCX) and company proof vault. Text is extracted page-by-page into traceable references (RFP-P1, EV-01)."
                    onUploaded={handleDocumentUploaded}
                    onDeleted={handleDocumentDeleted}
                    onSelectDocument={(doc) => setPreviewDoc(doc)}
                  />

                  {/* Four 3D Book-Cover Intelligence Modules */}
                  <div className="intelligence-section">
                    <div className="intelligence-heading">
                      <span className="eyebrow paper-eyebrow">THE INTELLIGENCE LAYER</span>
                      <h2>Understand before you propose.</h2>
                      <p>Select any physical volume to rotate open its full analysis workspace.</p>
                    </div>

                    <div className="insight-grid">
                      {Object.entries(INSIGHT_META).map(([key, meta]) => {
                        const ModIcon = meta.Icon
                        return (
                          <TiltCard3D
                            key={key}
                            as="button"
                            layoutId={`insight-${key}`}
                            className={`insight-card ${meta.cardClass}`}
                            accentColor={meta.color}
                            maxTilt={6}
                            ariaLabel={`Open ${meta.title}`}
                            onClick={() => setActiveInsight(key)}
                          >
                            <div className="book-spine" aria-hidden="true" />
                            <div className="insight-card-content">
                              <div className="insight-card-top">
                                <span className="insight-number font-mono">{meta.eyebrow}</span>
                                <span className="insight-live-chip">{getCardMetric(key)}</span>
                              </div>

                              <div className="insight-icon-wrap">
                                <ModIcon size={24} />
                              </div>

                              <div className="insight-card-body">
                                <h3>{meta.title}</h3>
                                <p>{meta.subtitle}</p>
                              </div>

                              <span className="insight-action">
                                <span>OPEN ANALYSIS</span>
                                <IconArrowUpRight size={14} />
                              </span>
                            </div>
                          </TiltCard3D>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>

        {/* Shared-Element Document Preview Modal */}
        <AnimatePresence>
          {previewDoc && (
            <motion.div
              className="doc-preview-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setPreviewDoc(null)}
            >
              <motion.div
                layoutId={`doc-card-${previewDoc.id}`}
                className="doc-preview-sheet"
                role="dialog"
                aria-modal="true"
                aria-label={`Preview ${previewDoc.original_filename}`}
                onClick={(e) => e.stopPropagation()}
                transition={{ type: 'spring', stiffness: 140, damping: 24 }}
              >
                <div className="doc-preview-header">
                  <div>
                    <div className="badge-cluster">
                      <span
                        className={`doc-role-badge ${
                          previewDoc.doc_role === 'evidence' ? 'badge-ev' : 'badge-rfp'
                        }`}
                      >
                        {previewDoc.doc_role === 'evidence' ? previewDoc.evidence_code || 'EV' : 'RFP'}
                      </span>
                      <span className="doc-type-chip">{previewDoc.file_type?.toUpperCase()}</span>
                      <span className="muted-ink">
                        {previewDoc.page_count}{' '}
                        {previewDoc.file_type === 'pdf' ? 'pages' : 'sections'} ·{' '}
                        {previewDoc.word_count} words
                      </span>
                    </div>
                    <h3>{previewDoc.original_filename}</h3>
                  </div>

                  <button
                    type="button"
                    className="sheet-close"
                    onClick={() => setPreviewDoc(null)}
                    aria-label="Close document preview"
                  >
                    <IconClose size={17} />
                  </button>
                </div>

                <div className="doc-preview-body">
                  {previewDoc.extraction_status === 'empty' ? (
                    <div className="status-banner status-error">
                      {previewDoc.extraction_error ||
                        'No selectable text was found in this document.'}
                    </div>
                  ) : !previewDoc.chunks?.length ? (
                    <p className="muted-ink">
                      No extracted text chunks available for this document.
                    </p>
                  ) : (
                    previewDoc.chunks.map((chunk) => (
                      <section key={chunk.id || chunk.chunk_ref} className="preview-chunk-card">
                        <div className="preview-chunk-head">
                          <span className="source-ref-pill">{chunk.chunk_ref}</span>
                          <strong>{chunk.section_title}</strong>
                        </div>
                        <pre className="preview-chunk-text">{chunk.content}</pre>
                      </section>
                    ))
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 3D Insight Book Modal */}
        <InsightBookModal
          activeInsight={activeInsight}
          insightMeta={activeInsight ? INSIGHT_META[activeInsight] : null}
          onClose={() => setActiveInsight(null)}
        >
          {renderActiveModule()}
        </InsightBookModal>
      </div>
    </MotionConfig>
  )
}

export default Workspace
