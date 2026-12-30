import { useState } from 'react'
import { IconAlert, IconRefresh } from './motion/Icons'

/**
 * Single unified Gemini configuration notice.
 * Automatically renders nothing once aiStatus.configured === true.
 */
export default function AiConfigNotice({
  aiStatus,
  capability = 'AI analysis',
  onRefreshStatus,
}) {
  const [checking, setChecking] = useState(false)

  if (aiStatus?.configured) return null

  const handleCheck = async () => {
    if (!onRefreshStatus || checking) return
    setChecking(true)
    try {
      await onRefreshStatus()
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="ai-config-notice" role="status" aria-live="polite">
      <div className="ai-config-notice-main">
        <span className="ai-config-notice-icon" aria-hidden="true">
          <IconAlert size={16} />
        </span>
        <div className="ai-config-notice-copy">
          <strong>Gemini API Key Required</strong>
          <p>
            Add <code>GEMINI_API_KEY</code> to <code>backend/.env</code> and restart the backend
            to enable {capability}. Uploads, extraction, manual editing and exports still work.
          </p>
        </div>
      </div>

      {onRefreshStatus && (
        <button
          type="button"
          className="ai-config-recheck-btn"
          onClick={handleCheck}
          disabled={checking}
        >
          <IconRefresh size={13} className={checking ? 'spin-icon' : ''} />
          <span>{checking ? 'Checking...' : 'Check Status'}</span>
        </button>
      )}
    </div>
  )
}
