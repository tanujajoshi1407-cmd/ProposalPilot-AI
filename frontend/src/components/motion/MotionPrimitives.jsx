import { useRef } from 'react'
import { motion, useMotionValue, useSpring, useScroll } from 'framer-motion'
import { usePrefersReducedMotion } from '../../hooks/useParallax'

/**
 * Top reading / scroll progress rail with brand gradient.
 */
export function ScrollProgressRail() {
  const { scrollYProgress } = useScroll()
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 32,
    restDelta: 0.001,
  })
  const reduced = usePrefersReducedMotion()
  if (reduced) return null

  return (
    <motion.div
      className="scroll-progress-rail"
      style={{ scaleX }}
      aria-hidden="true"
    />
  )
}

/**
 * Soft atmospheric morphing liquid blobs & ambient dust particles.
 * GPU-composited transforms only.
 */
export function LiquidAmbient({ variant = 'hero' }) {
  return (
    <div className={`liquid-ambient liquid-ambient-${variant}`} aria-hidden="true">
      <div className="liquid-blob blob-red" />
      <div className="liquid-blob blob-amber" />
      <div className="liquid-blob blob-teal" />
      <div className="ambient-grain" />
      {variant === 'hero' && (
        <div className="ambient-particles">
          {Array.from({ length: 14 }).map((_, idx) => (
            <span
              key={idx}
              className="ambient-particle"
              style={{
                '--p-idx': idx,
                '--p-left': `${6 + ((idx * 17) % 88)}%`,
                '--p-top': `${8 + ((idx * 29) % 80)}%`,
                '--p-size': `${2 + (idx % 3) * 1.5}px`,
                '--p-delay': `${(idx * 0.7) % 5}s`,
                '--p-dur': `${7 + (idx % 5) * 1.8}s`,
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * DepthLayer reacts to parent CSS variables (--px, --py) and --scroll-y
 * strictly via GPU translate3d() — zero layout thrash, zero React re-renders.
 */
export function DepthLayer({
  depth = 0.3,
  scrollSpeed = 0,
  className = '',
  style,
  children,
}) {
  return (
    <div
      className={`depth-layer ${className}`}
      style={{
        '--d-factor': depth,
        '--d-scroll': scrollSpeed,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

/**
 * Magnetic hover button — pulls smoothly toward cursor using motion values
 * (zero React re-renders per frame).
 */
export function MagneticButton({
  children,
  className = '',
  strength = 0.28,
  onClick,
  type = 'button',
  disabled = false,
  ...rest
}) {
  const ref = useRef(null)
  const reduced = usePrefersReducedMotion()
  const rawX = useMotionValue(0)
  const rawY = useMotionValue(0)
  const x = useSpring(rawX, { stiffness: 260, damping: 18, mass: 0.4 })
  const y = useSpring(rawY, { stiffness: 260, damping: 18, mass: 0.4 })

  const handleMove = (event) => {
    if (reduced || disabled || !ref.current) return
    if (!window.matchMedia?.('(pointer: fine)').matches) return
    const rect = ref.current.getBoundingClientRect()
    const dx = event.clientX - (rect.left + rect.width / 2)
    const dy = event.clientY - (rect.top + rect.height / 2)
    rawX.set(dx * strength)
    rawY.set(dy * strength)
  }

  const handleLeave = () => {
    rawX.set(0)
    rawY.set(0)
  }

  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={disabled}
      onClick={onClick}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      whileTap={reduced || disabled ? undefined : { scale: 0.96 }}
      style={reduced ? undefined : { x, y }}
      className={`magnetic-btn ${className}`}
      {...rest}
    >
      {children}
    </motion.button>
  )
}

/**
 * Interactive 3D perspective tilt card with inner specular light follow
 * and smooth spring return on pointer leave. Uses CSS vars for zero re-renders.
 */
export function TiltCard3D({
  children,
  className = '',
  maxTilt = 7,
  onClick,
  as = 'div',
  layoutId,
  accentColor,
  ariaLabel,
  type,
}) {
  const ref = useRef(null)
  const reduced = usePrefersReducedMotion()

  const handlePointerMove = (event) => {
    const el = ref.current
    if (!el || reduced) return
    if (!window.matchMedia?.('(pointer: fine)').matches) return
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const nx = (event.clientX - rect.left) / rect.width
    const ny = (event.clientY - rect.top) / rect.height
    const rx = (0.5 - ny) * maxTilt * 2
    const ry = (nx - 0.5) * maxTilt * 2
    el.style.setProperty('--tilt-rx', `${rx.toFixed(2)}deg`)
    el.style.setProperty('--tilt-ry', `${ry.toFixed(2)}deg`)
    el.style.setProperty('--spot-x', `${(nx * 100).toFixed(1)}%`)
    el.style.setProperty('--spot-y', `${(ny * 100).toFixed(1)}%`)
    el.style.setProperty('--spot-o', '1')
  }

  const handlePointerLeave = () => {
    const el = ref.current
    if (!el) return
    el.style.setProperty('--tilt-rx', '0deg')
    el.style.setProperty('--tilt-ry', '0deg')
    el.style.setProperty('--spot-o', '0')
  }

  const Component = as === 'button' ? motion.button : motion.div

  return (
    <Component
      ref={ref}
      layoutId={layoutId}
      type={as === 'button' ? type || 'button' : undefined}
      onClick={onClick}
      aria-label={ariaLabel}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{ '--card-accent': accentColor }}
      className={`tilt-card-3d ${className}`}
    >
      <span className="tilt-card-spotlight" aria-hidden="true" />
      <span className="tilt-card-border-glow" aria-hidden="true" />
      {children}
    </Component>
  )
}
