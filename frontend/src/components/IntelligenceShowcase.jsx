import { motion } from 'framer-motion'
import { TiltCard3D, MagneticButton } from './motion/MotionPrimitives'
import {
  IconArrowUpRight,
  IconCompass,
  IconRadar,
  IconShieldCheck,
  IconSpark,
} from './motion/Icons'

const SHOWCASE_MODULES = [
  {
    key: 'rfp',
    num: '01',
    title: 'RFP Intelligence',
    tag: 'DISSECTION ENGINE',
    color: '#F16B78',
    surfaceClass: 'showcase-rfp',
    icon: IconSpark,
    desc: 'Extracts mandatory requirements, deadlines, deliverables, evaluation criteria and legal clauses with exact page references.',
    points: ['Category & priority filters', 'Instant keyword search', 'Traceable RFP-P# citations'],
  },
  {
    key: 'risk',
    num: '02',
    title: 'Risk Radar',
    tag: 'THREAT DETECTION',
    color: '#F08A28',
    surfaceClass: 'showcase-risk',
    icon: IconRadar,
    desc: 'Surfaces ambiguous clauses, unrealistic timelines, strict eligibility gates, penalties and disqualification traps.',
    points: ['Visual radar distribution', 'High / Medium / Low severity', 'Actionable mitigation steps'],
  },
  {
    key: 'evidence',
    num: '03',
    title: 'Evidence Intelligence',
    tag: 'VERIFIED PROOF VAULT',
    color: '#159B88',
    surfaceClass: 'showcase-evidence',
    icon: IconShieldCheck,
    desc: 'Assigns every company file a unique EV-ID and links verified proof directly to RFP requirements — never fabricating claims.',
    points: ['Automatic & manual linking', 'Explicit [EVIDENCE GAP] flags', 'Full chunk preview reader'],
  },
  {
    key: 'compliance',
    num: '04',
    title: 'Compliance Score',
    tag: 'EDITORIAL & AUDIT STUDIO',
    color: '#F5C842',
    surfaceClass: 'showcase-compliance',
    icon: IconCompass,
    desc: 'Combines an editable compliance matrix, warm-paper proposal studio and a separate skeptical AI audit pass with exports.',
    points: ['10-section inline editor', 'Independent readiness ring', 'DOCX, PDF & CSV exports'],
  },
]

export default function IntelligenceShowcase({ onJumpToWorkspace }) {
  return (
    <section
      id="intelligence"
      className="showcase-section"
      aria-labelledby="showcase-heading"
    >
      <div className="showcase-inner">
        <div className="showcase-header">
          <div>
            <p className="eyebrow">FOUR INTEGRATED ENGINES</p>
            <h2 id="showcase-heading">
              Intelligence layered like <br />
              <span>editorial craftsmanship.</span>
            </h2>
          </div>
          <p className="showcase-intro">
            Open any project folder in the Spatial Canvas above to unlock all
            four interactive 3D book modules powered by your live documents.
          </p>
        </div>

        <div className="showcase-grid">
          {SHOWCASE_MODULES.map((mod, idx) => {
            const Icon = mod.icon
            return (
              <motion.div
                key={mod.key}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{
                  delay: idx * 0.08,
                  duration: 0.65,
                  ease: [0.22, 1, 0.36, 1],
                }}
              >
                <TiltCard3D
                  className={`showcase-card ${mod.surfaceClass}`}
                  accentColor={mod.color}
                  maxTilt={6}
                >
                  <div className="showcase-card-head">
                    <span className="showcase-num font-mono">{mod.num}</span>
                    <span className="showcase-tag">{mod.tag}</span>
                  </div>

                  <div className="showcase-icon-ring">
                    <Icon size={22} />
                  </div>

                  <h3>{mod.title}</h3>
                  <p>{mod.desc}</p>

                  <ul className="showcase-points">
                    {mod.points.map((pt) => (
                      <li key={pt}>{pt}</li>
                    ))}
                  </ul>
                </TiltCard3D>
              </motion.div>
            )
          })}
        </div>

        <div className="showcase-footer-cta">
          <MagneticButton className="btn-hero-primary" onClick={onJumpToWorkspace}>
            <span>Open Spatial Workspace</span>
            <span className="btn-cta-icon">
              <IconArrowUpRight size={17} />
            </span>
          </MagneticButton>
        </div>
      </div>
    </section>
  )
}
