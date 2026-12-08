import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api/client.js'
import { usePolling } from './usePolling.js'
import { aggregateSample, deriveKpis, derivePrevious, filterSince } from '../utils/dashboardData.js'

const PAGE_SIZE = 100 // teto da API
const MAX_PAGES = 10 // amostra de até 1.000 entregas recentes

// Busca as páginas mais recentes (ordenadas por portal_updated_at desc) em paralelo.
async function fetchSample() {
  const first = await api.getDeliveries({ page: 1, pageSize: PAGE_SIZE })
  const pages = Math.min(first.total_pages ?? 1, MAX_PAGES)
  const rest = pages > 1 ? await Promise.all(Array.from({ length: pages - 1 }, (_, i) => api.getDeliveries({ page: i + 2, pageSize: PAGE_SIZE }))) : []
  return { items: [first, ...rest].flatMap((p) => p.items || []), total: first.total ?? 0 }
}

async function fetchDashboard(days) {
  const [metrics, doubled, sample] = await Promise.all([
    api.getDashboardMetrics({ days }),
    days ? api.getDashboardMetrics({ days: Math.min(days * 2, 365) }) : Promise.resolve(null),
    fetchSample(),
  ])

  const since = metrics.period?.since ?? null
  const inWindow = filterSince(sample.items, since)
  const oldest = sample.items[sample.items.length - 1]
  // A amostra é parcial só se a base é maior que o recorte E ele ainda alcança o início da janela.
  const truncated =
    sample.items.length < sample.total && (!since || filterSince([oldest], since).length === 1)

  return {
    metrics,
    kpis: deriveKpis(metrics),
    previous: days && days * 2 <= 365 ? derivePrevious(metrics, doubled) : null,
    geo: aggregateSample(inWindow),
    truncated,
    baseTotal: sample.total,
    loadedAt: Date.now(),
  }
}

// Dados do dashboard com atualização silenciosa a cada 15 s (mesmo contrato das outras telas).
export function useDashboard(days) {
  const [view, setView] = useState({ state: 'loading', data: null, error: null })
  const [refreshFailed, setRefreshFailed] = useState(false)
  const request = useRef(0)

  const load = useCallback(
    async ({ silent = false } = {}) => {
      const id = ++request.current
      if (!silent) setView((v) => ({ ...v, state: 'loading', error: null }))
      try {
        const data = await fetchDashboard(days)
        if (id !== request.current) return
        setView({ state: 'ready', data, error: null })
        setRefreshFailed(false)
      } catch (error) {
        if (id !== request.current) return
        if (silent) setRefreshFailed(true) // mantém o que já está na tela
        else setView({ state: 'error', data: null, error })
      }
    },
    [days],
  )

  useEffect(() => {
    load()
  }, [load])

  usePolling(() => load({ silent: true }))

  return { ...view, refreshFailed, reload: () => load() }
}
