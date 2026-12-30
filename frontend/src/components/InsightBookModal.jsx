import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { IconArrowLeft, IconClose } from './motion/Icons'

export default function InsightBookModal({
  activeInsight,
  insightMeta,
  onClose,
  children,
}) {
  const [openedInsight, setOpenedInsight] = useState(null)
  const isBookOpened = Boolean(activeInsight && openedInsight === activeInsight)

  useEffect(() => {
    if (!activeInsight) {
      return
    }
    const current = activeInsight
    const timer = setTimeout(() => {
      setOpenedInsight(current)
    }, 240)

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)

    return () => {
      clearTimeout(timer)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [activeInsight, onClose])

  const CoverIcon = insightMeta?.Icon

  return (
    <AnimatePresence>
      {activeInsight && insightMeta && (
        <motion.div
          className="insight-detail"
          role="dialog"
          aria-modal="true"
          aria-label={insightMeta.title}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          onClick={onClose}
        >
          <div className="insight-book-stage" onClick={(e) => e.stopPropagation()}>
            {/* Warm-paper inner analysis workspace — reveals cleanly as cover swings open */}
            <motion.div
              className={`insight-inner-page ${isBookOpened ? 'book-open' : ''}`}
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: isBookOpened ? 1 : 0.97 }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            >
              <div
                className="insight-page-topbar"
                style={{ '--mod-accent': insightMeta.color }}
              >
                <div className="insight-page-topbar-left">
                  <button
                    type="button"
                    className="btn-back-book"
                    onClick={onClose}
                  >
                    <IconArrowLeft size={14} />
                    <span>Back</span>
                  </button>
                  <span
                    className="insight-module-dot"
                    style={{ background: insightMeta.color }}
                    aria-hidden="true"
                  />
                  <div>
                    <span className="insight-topbar-eyebrow font-mono">
                      {insightMeta.eyebrow}
                    </span>
                    <h2>{insightMeta.title}</h2>
                  </div>
                </div>

                <button
                  type="button"
                  className="sheet-close"
                  onClick={onClose}
                  aria-label={`Close ${insightMeta.title}`}
                >
                  <IconClose size={17} />
                </button>
              </div>

              <div className="insight-page-scroll">{children}</div>
            </motion.div>

            {/* 3D Physical Book Cover swinging around its left spine edge */}
            <motion.div
              layoutId={`insight-${activeInsight}`}
              className={`insight-detail-cover ${
                activeInsight === 'evidence' ? 'cover-light-ink' : ''
              }`}
              style={{
                background: insightMeta.color,
                pointerEvents: isBookOpened ? 'none' : 'auto',
              }}
              initial={{ rotateY: 0, opacity: 1 }}
              animate={{
                rotateY: isBookOpened ? -128 : 0,
                opacity: isBookOpened ? 0 : 1,
              }}
              exit={{
                rotateY: 0,
                opacity: 0,
                transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] },
              }}
              transition={{
                rotateY: { duration: 0.85, ease: [0.22, 1, 0.36, 1] },
                opacity: { delay: isBookOpened ? 0.5 : 0, duration: 0.25 },
                layout: { type: 'spring', stiffness: 120, damping: 22 },
              }}
            >
              <div className="book-cover-spine" aria-hidden="true" />
              <span className="insight-number font-mono">{insightMeta.eyebrow}</span>
              <div className="insight-cover-center">
                {CoverIcon && (
                  <div className="insight-cover-icon-box">
                    <CoverIcon size={38} />
                  </div>
                )}
                <h1>{insightMeta.title}</h1>
                <p>{insightMeta.subtitle}</p>
              </div>
              <span className="insight-action font-mono">
                OPENING ANALYSIS VOLUME...
              </span>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
