import { useRef } from 'react'
import { motion } from 'framer-motion'
import { usePointerParallax } from '../hooks/useParallax'
import {
  DepthLayer,
  LiquidAmbient,
  MagneticButton,
  TiltCard3D,
} from './motion/MotionPrimitives'
import {
  IconArrowUpRight,
  IconDocument,
  IconRadar,
  IconShieldCheck,
  IconSpark,
} from './motion/Icons'

export default function HeroExperience({
  onEnterWorkspace,
  onExploreIntelligence,
  projectCount = 0,
  aiStatus,
}) {
  const heroRef = useRef(null)
  usePointerParallax(heroRef)

  return (
    <section
      id="hero"
      ref={heroRef}
      className="hero-stage"
      aria-label="ProposalPilot AI Introduction"
    >
      {/* Layer 1: Atmospheric Liquid Gradient & Ambient Dust */}
      <LiquidAmbient variant="hero" />

      {/* Layer 2: Distant Architectural Environment (Grid + Orbits) */}
      <DepthLayer depth={0.14} scrollSpeed={0.08} className="hero-bg-geometry">
        <div className="hero-grid-plane" aria-hidden="true" />
        <div className="hero-orbit hero-orbit-lg" aria-hidden="true" />
        <div className="hero-orbit hero-orbit-md" aria-hidden="true" />
        <div className="hero-orbit hero-orbit-sm" aria-hidden="true" />
        <div className="hero-horizon-glow" aria-hidden="true" />
      </DepthLayer>

      {/* Layer 3: Floating Translucent Document Silhouettes */}
      <DepthLayer depth={0.28} scrollSpeed={0.16} className="hero-doc-silhouettes">
        <div className="silhouette-sheet sil-one" aria-hidden="true">
          <div className="sil-line short" />
          <div className="sil-line" />
          <div className="sil-line" />
          <div className="sil-line mid" />
          <span className="sil-tag">RFP-P01</span>
        </div>
        <div className="silhouette-sheet sil-two" aria-hidden="true">
          <div className="sil-line short" />
          <div className="sil-line mid" />
          <div className="sil-line" />
          <span className="sil-tag">EV-04</span>
        </div>
      </DepthLayer>

      {/* Main Split Editorial Foreground */}
      <div className="hero-container">
        <motion.div
          className="hero-copy-col"
          initial={{ opacity: 0.92, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="hero-eyebrow-pill">
            <span className="hero-pulse-dot" aria-hidden="true" />
            <span>PROPOSALPILOT · INTELLIGENCE IN MOTION</span>
          </div>

          <h1 className="hero-headline">
            Your next <br />
            <span className="hero-headline-accent">winning proposal</span>
            <br />
            starts here.
          </h1>

          <p className="hero-subcopy">
            Transform complex RFPs into evidence-backed, audit-ready proposals
            with intelligent automation.
          </p>

          <div className="hero-cta-row">
            <MagneticButton
              className="btn-hero-primary"
              onClick={onEnterWorkspace}
            >
              <span>Enter Workspace</span>
              <span className="btn-cta-icon">
                <IconArrowUpRight size={17} />
              </span>
            </MagneticButton>

            <MagneticButton
              className="btn-hero-secondary"
              strength={0.18}
              onClick={onExploreIntelligence}
            >
              <span>Explore Intelligence</span>
            </MagneticButton>
          </div>

          <div className="hero-meta-strip">
            <div className="hero-meta-item">
              <strong>{String(projectCount).padStart(2, '0')}</strong>
              <span>Active Spaces</span>
            </div>
            <span className="hero-meta-divider" aria-hidden="true" />
            <div className="hero-meta-item">
              <strong>04</strong>
              <span>AI Engines</span>
            </div>
            <span className="hero-meta-divider" aria-hidden="true" />
            <div className="hero-meta-item">
              <strong>{aiStatus?.configured ? 'LIVE' : 'LOCAL'}</strong>
              <span>{aiStatus?.configured ? 'Gemini Ready' : 'Vault Mode'}</span>
            </div>
          </div>
        </motion.div>

        {/* Layer 4 & 5: Foreground Interactive Transformation Artifact */}
        <div className="hero-visual-col">
          <DepthLayer depth={0.42} scrollSpeed={0.12} className="hero-artifact-wrap">
            {/* Mid-depth Floating Signal Chips */}
            <div className="float-signal signal-req" aria-hidden="true">
              <span className="signal-icon red">
                <IconSpark size={13} />
              </span>
              <div>
                <strong>RFP-P04</strong>
                <small>Mandatory Clause Mapped</small>
              </div>
            </div>

            <div className="float-signal signal-risk" aria-hidden="true">
              <span className="signal-icon amber">
                <IconRadar size={13} />
              </span>
              <div>
                <strong>Risk Radar</strong>
                <small>Ambiguous SLA Flagged</small>
              </div>
            </div>

            <div className="float-signal signal-ev" aria-hidden="true">
              <span className="signal-icon teal">
                <IconShieldCheck size={13} />
              </span>
              <div>
                <strong>EV-01 Verified</strong>
                <small>Proof Linked &amp; Cited</small>
              </div>
            </div>

            {/* Primary 3D Tilt Glass Transformation Stage */}
            <TiltCard3D
              className="transform-artifact"
              maxTilt={8}
              accentColor="#F16B78"
            >
              <div className="artifact-layer-back" aria-hidden="true" />
              <div className="artifact-card-inner">
                <div className="artifact-top-bar">
                  <div className="artifact-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </div>
                  <span className="artifact-label">LIVE PIPELINE</span>
                </div>

                {/* Source RFP Stage */}
                <div className="artifact-stage-row source-stage">
                  <div className="stage-icon-box box-rfp">
                    <IconDocument size={16} />
                  </div>
                  <div className="stage-text">
                    <span className="stage-tag">SOURCE INPUT · PDF / DOCX</span>
                    <strong>Complex Request for Proposal</strong>
                    <div className="stage-mini-lines" aria-hidden="true">
                      <span className="w-80" />
                      <span className="w-60" />
                    </div>
                  </div>
                </div>

                {/* Animated Transformation Rail */}
                <div className="artifact-flow-connector" aria-hidden="true">
                  <span className="flow-track">
                    <span className="flow-pulse" />
                  </span>
                  <span className="flow-pill">AI EXTRACTION · GROUNDING · AUDIT</span>
                  <span className="flow-track">
                    <span className="flow-pulse delay" />
                  </span>
                </div>

                {/* Output Audited Proposal Paper */}
                <div className="artifact-output-paper">
                  <div className="output-paper-head">
                    <span className="paper-badge">AUDIT-READY PROPOSAL</span>
                    <span className="paper-score">TRACEABLE</span>
                  </div>
                  <div className="output-paper-body">
                    <div className="output-row">
                      <span className="out-dot dot-red" />
                      <span>Requirements extracted with page refs</span>
                      <code className="out-code">P1–P9</code>
                    </div>
                    <div className="output-row">
                      <span className="out-dot dot-amber" />
                      <span>Contractual risks &amp; traps isolated</span>
                      <code className="out-code">RADAR</code>
                    </div>
                    <div className="output-row">
                      <span className="out-dot dot-teal" />
                      <span>Evidence claims strictly cited</span>
                      <code className="out-code">EV-ID</code>
                    </div>
                    <div className="output-row">
                      <span className="out-dot dot-yellow" />
                      <span>Independent audit + matrix export</span>
                      <code className="out-code">DOCX</code>
                    </div>
                  </div>
                </div>
              </div>
            </TiltCard3D>
          </DepthLayer>
        </div>
      </div>

      {/* Subtle Scroll Cue */}
      <button
        type="button"
        className="hero-scroll-cue"
        onClick={onEnterWorkspace}
        aria-label="Scroll down to workspace"
      >
        <span className="scroll-cue-line" aria-hidden="true" />
        <span>SCROLL TO WORKSPACE</span>
      </button>
    </section>
  )
}
