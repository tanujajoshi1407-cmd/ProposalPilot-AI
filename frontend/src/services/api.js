const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/$/, '')

async function parseResponse(response) {
  const contentType = response.headers.get('content-type') || ''
  let payload = null
  if (contentType.includes('application/json')) {
    payload = await response.json()
  } else {
    const text = await response.text()
    payload = { detail: text || response.statusText }
  }

  if (!response.ok) {
    const message =
      (payload && (payload.detail || payload.message)) ||
      `Request failed (${response.status})`
    const error = new Error(message)
    error.status = response.status
    error.payload = payload
    throw error
  }

  return payload
}

export async function apiRequest(path, options = {}) {
  const headers = { ...(options.headers || {}) }
  if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json'
  }
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  })
  return parseResponse(response)
}

export function uploadDocumentWithProgress({
  projectId,
  file,
  role = 'rfp',
  category = '',
  onProgress,
}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const url = `${API_BASE}/api/projects/${projectId}/documents`

    xhr.open('POST', url)

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && onProgress) {
        const percent = Math.round((event.loaded / event.total) * 100)
        onProgress(percent)
      }
    })

    xhr.addEventListener('load', () => {
      let payload = null
      try {
        payload = JSON.parse(xhr.responseText || '{}')
      } catch {
        payload = { detail: xhr.responseText || xhr.statusText }
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload)
      } else {
        const error = new Error(payload.detail || payload.message || `Upload failed (${xhr.status})`)
        error.status = xhr.status
        reject(error)
      }
    })

    xhr.addEventListener('error', () => {
      reject(new Error('Could not reach the backend server. Make sure FastAPI is running on port 8000.'))
    })

    xhr.addEventListener('abort', () => {
      reject(new Error('Upload canceled.'))
    })

    const formData = new FormData()
    formData.append('file', file)
    formData.append('role', role)
    if (category) formData.append('category', category)

    xhr.send(formData)
  })
}

export async function downloadExport(path, fallbackFilename) {
  const response = await fetch(`${API_BASE}${path}`)
  if (!response.ok) {
    let message = `Export failed (${response.status})`
    try {
      const errData = await response.json()
      message = errData.detail || message
    } catch {
      // ignore non-JSON body
    }
    throw new Error(message)
  }

  const blob = await response.blob()
  const disposition = response.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename="?([^";\n]+)"?/i)
  const filename = match ? match[1] : fallbackFilename

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return filename
}

export const api = {
  baseUrl: API_BASE,
  getHealth: () => apiRequest('/health'),
  getAiStatus: () => apiRequest('/api/ai/status'),

  listProjects: () => apiRequest('/api/projects'),
  createProject: (data) => apiRequest('/api/projects', { method: 'POST', body: JSON.stringify(data) }),
  getProject: (projectId) => apiRequest(`/api/projects/${projectId}`),
  updateProject: (projectId, data) =>
    apiRequest(`/api/projects/${projectId}`, { method: 'PATCH', body: JSON.stringify(data) }),

  listDocuments: (projectId, role) =>
    apiRequest(`/api/projects/${projectId}/documents${role ? `?role=${role}` : ''}`),
  getDocument: (projectId, docId) => apiRequest(`/api/projects/${projectId}/documents/${docId}`),
  deleteDocument: (projectId, docId) =>
    apiRequest(`/api/projects/${projectId}/documents/${docId}`, { method: 'DELETE' }),
  uploadDocument: uploadDocumentWithProgress,

  getRfpAnalysis: (projectId) => apiRequest(`/api/projects/${projectId}/rfp-analysis`),
  runRfpAnalysis: (projectId) => apiRequest(`/api/projects/${projectId}/rfp-analysis/run`, { method: 'POST' }),

  getRiskRadar: (projectId) => apiRequest(`/api/projects/${projectId}/risk-radar`),
  runRiskRadar: (projectId) => apiRequest(`/api/projects/${projectId}/risk-radar/run`, { method: 'POST' }),

  getEvidence: (projectId) => apiRequest(`/api/projects/${projectId}/evidence`),
  mapEvidence: (projectId) => apiRequest(`/api/projects/${projectId}/evidence/map`, { method: 'POST' }),
  updateEvidenceLink: (projectId, itemId, data) =>
    apiRequest(`/api/projects/${projectId}/evidence/requirements/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  getProposal: (projectId) => apiRequest(`/api/projects/${projectId}/proposal`),
  generateProposal: (projectId) => apiRequest(`/api/projects/${projectId}/proposal/generate`, { method: 'POST' }),
  saveProposal: (projectId, proposalId, data) =>
    apiRequest(`/api/projects/${projectId}/proposal/${proposalId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  getAudit: (projectId) => apiRequest(`/api/projects/${projectId}/audit`),
  runAudit: (projectId) => apiRequest(`/api/projects/${projectId}/audit/run`, { method: 'POST' }),

  getCompliance: (projectId) => apiRequest(`/api/projects/${projectId}/compliance`),
  generateCompliance: (projectId, useAi = true) =>
    apiRequest(`/api/projects/${projectId}/compliance/generate?use_ai=${useAi ? 'true' : 'false'}`, {
      method: 'POST',
    }),
  updateComplianceItem: (projectId, itemId, data) =>
    apiRequest(`/api/projects/${projectId}/compliance/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  exportProposal: (projectId, format = 'docx') =>
    downloadExport(`/api/projects/${projectId}/export/proposal?format=${format}`, `proposal.${format}`),
  exportCompliance: (projectId, format = 'pdf') =>
    downloadExport(`/api/projects/${projectId}/export/compliance?format=${format}`, `compliance_matrix.${format}`),
}
