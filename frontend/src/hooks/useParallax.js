import { useEffect, useState } from 'react'

/**
 * Tracks whether the user prefers reduced motion.
 */
export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })

  useEffect(() => {
    if (!window.matchMedia) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (event) => setReduced(event.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  return reduced
}

/**
 * Single passive scroll listener updating CSS custom properties (--scroll-y, --scroll-p)
 * via requestAnimationFrame. Zero React re-renders per scroll tick.
 */
export function useGlobalScrollParallax() {
  const reduced = usePrefersReducedMotion()

  useEffect(() => {
    if (reduced) {
      document.documentElement.style.setProperty('--scroll-y', '0')
      document.documentElement.style.setProperty('--scroll-p', '0')
      return
    }

    let rafId = null
    let ticking = false

    const update = () => {
      const y = window.scrollY || 0
      const maxScroll = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight
      )
      const progress = Math.min(1, Math.max(0, y / maxScroll))
      document.documentElement.style.setProperty('--scroll-y', String(y.toFixed(1)))
      document.documentElement.style.setProperty('--scroll-p', progress.toFixed(4))
      ticking = false
    }

    const onScroll = () => {
      if (!ticking) {
        ticking = true
        rafId = window.requestAnimationFrame(update)
      }
    }

    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })

    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (rafId !== null) window.cancelAnimationFrame(rafId)
    }
  }, [reduced])
}

/**
 * Smooth pointer parallax that writes --pointer-x / --pointer-y (-1..1) directly
 * onto a target element via requestAnimationFrame lerp — zero React re-renders.
 */
export function usePointerParallax(ref, { disabled = false, damping = 0.085 } = {}) {
  const reduced = usePrefersReducedMotion()

  useEffect(() => {
    const el = ref?.current
    if (!el || disabled || reduced) return

    // Skip heavy pointer tracking on coarse/touch devices
    const isFinePointer = window.matchMedia?.('(pointer: fine)').matches
    if (!isFinePointer) return

    let targetX = 0
    let targetY = 0
    let currentX = 0
    let currentY = 0
    let rafId = null
    let active = false

    const tick = () => {
      currentX += (targetX - currentX) * damping
      currentY += (targetY - currentY) * damping
      el.style.setProperty('--px', currentX.toFixed(4))
      el.style.setProperty('--py', currentY.toFixed(4))

      if (Math.abs(targetX - currentX) > 0.001 || Math.abs(targetY - currentY) > 0.001) {
        rafId = window.requestAnimationFrame(tick)
      } else {
        active = false
        rafId = null
      }
    }

    const schedule = () => {
      if (!active) {
        active = true
        rafId = window.requestAnimationFrame(tick)
      }
    }

    const onPointerMove = (event) => {
      const rect = el.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1
      const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1
      targetX = Math.max(-1, Math.min(1, nx))
      targetY = Math.max(-1, Math.min(1, ny))
      schedule()
    }

    const onPointerLeave = () => {
      targetX = 0
      targetY = 0
      schedule()
    }

    el.addEventListener('pointermove', onPointerMove, { passive: true })
    el.addEventListener('pointerleave', onPointerLeave, { passive: true })

    return () => {
      el.removeEventListener('pointermove', onPointerMove)
      el.removeEventListener('pointerleave', onPointerLeave)
      if (rafId !== null) window.cancelAnimationFrame(rafId)
    }
  }, [ref, disabled, damping, reduced])
}
