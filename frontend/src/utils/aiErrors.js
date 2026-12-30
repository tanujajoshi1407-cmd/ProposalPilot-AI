/**
 * Detects backend responses caused strictly by a missing GEMINI_API_KEY so
 * transient 503 high-demand errors are never mistaken for a missing key.
 */
export function isMissingGeminiKeyError(error) {
  if (!error) return false
  const msg = String(error.message || '').toLowerCase()
  return (
    msg.includes('gemini_api_key is not configured') ||
    msg.includes('google_api_key is not configured')
  )
}

/**
 * Detects temporary Gemini overload / rate-limit / 503 errors suitable for
 * friendly retry messaging in the UI.
 */
export function isTransientGeminiError(error) {
  if (!error || isMissingGeminiKeyError(error)) return false
  if (error.status === 503 || error.status === 429) return true
  const msg = String(error.message || '').toLowerCase()
  return (
    msg.includes('temporarily unavailable') ||
    msg.includes('temporarily busy') ||
    msg.includes('high demand') ||
    msg.includes('rate limit') ||
    msg.includes('retried automatically')
  )
}
