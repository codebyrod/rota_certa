// Cliente HTTP centralizado. O front só faz GET e só conversa com a API local.
const BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/+$/, '')

export class ApiError extends Error {
  constructor(message, { status = 0, network = false } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.network = network
  }
}

function buildQuery(params = {}) {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    search.set(key, String(value))
  })
  const qs = search.toString()
  return qs ? `?${qs}` : ''
}

async function request(path, params) {
  let response
  try {
    response = await fetch(`${BASE_URL}${path}${buildQuery(params)}`, {
      headers: { Accept: 'application/json' },
    })
  } catch {
    throw new ApiError('Não foi possível conectar à API.', { network: true })
  }

  if (!response.ok) {
    const message =
      response.status === 404
        ? 'Registro não encontrado.'
        : response.status === 503
          ? 'A API ou o banco de dados está indisponível.'
          : `A API respondeu com erro ${response.status}.`
    throw new ApiError(message, { status: response.status })
  }

  try {
    return await response.json()
  } catch {
    throw new ApiError('Resposta inválida da API.', { status: response.status })
  }
}

export const api = {
  getHealth: () => request('/api/health'),
  getSyncStatus: () => request('/api/sync/status'),
  getStatuses: () => request('/api/statuses'),
  getDashboardMetrics: ({ days } = {}) => request('/api/dashboard/metrics', { days }),
  getDeliveries: ({ page = 1, pageSize = 20, status, q } = {}) =>
    request('/api/deliveries', { page, page_size: pageSize, status, q }),
  getDelivery: (trackingCode) => request(`/api/deliveries/${encodeURIComponent(trackingCode)}`),
}
