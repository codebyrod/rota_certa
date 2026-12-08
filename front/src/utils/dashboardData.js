// Agregações do dashboard. Tudo aqui é função pura (sem rede, sem React).
//
// Fontes de dados (a API não foi alterada):
//  - /api/dashboard/metrics -> totais exatos (status, frete, mercadoria, tempo médio)
//  - /api/deliveries        -> amostra das entregas mais recentes, usada para o que a API ainda não
//                              agrega: geografia, corredores, prazo (SLA) e evolução diária.

const TZ = 'America/Sao_Paulo'

// Status que encerram o ciclo da entrega (não contam como "em andamento").
export const TERMINAL = new Set(['entregue', 'cancelada', 'devolvida'])
// Status que pedem atenção imediata.
export const CRITICAL = new Set(['atrasada', 'com_ocorrencia', 'devolvida'])

const norm = (s) => String(s ?? '').trim().toLowerCase()
const upper = (s) => String(s ?? '').trim().toUpperCase()

const ymdFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

// Timestamps do backend são UTC; sem sufixo de fuso, assume-se UTC (igual a utils/formatters.js).
function parseTs(value) {
  if (!value) return null
  const raw = String(value)
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(raw)
  const d = new Date(hasZone ? raw : `${raw}Z`)
  return Number.isNaN(d.getTime()) ? null : d
}

// Data civil (YYYY-MM-DD) no fuso de São Paulo.
export function spDate(value) {
  const d = value instanceof Date ? value : parseTs(value)
  return d ? ymdFormatter.format(d) : null
}

const dayMs = 86400000
function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + n))
  return date.toISOString().slice(0, 10)
}
function diffDays(a, b) {
  const [ya, ma, da] = a.split('-').map(Number)
  const [yb, mb, db] = b.split('-').map(Number)
  return Math.round((Date.UTC(ya, ma - 1, da) - Date.UTC(yb, mb - 1, db)) / dayMs)
}

const pct = (num, den) => (den > 0 ? (num / den) * 100 : null)

// ---------------------------------------------------------------------------
// KPIs a partir de /api/dashboard/metrics
// ---------------------------------------------------------------------------
export function statusCount(metrics, status) {
  return metrics?.statuses?.items?.find((i) => norm(i.status) === status)?.count ?? 0
}

export function deriveKpis(metrics) {
  if (!metrics) return null
  const total = metrics.total_deliveries ?? 0
  const delivered = statusCount(metrics, 'entregue')
  const terminal = (metrics.statuses?.items || [])
    .filter((i) => TERMINAL.has(norm(i.status)))
    .reduce((sum, i) => sum + i.count, 0)
  const freight = metrics.freight_value?.sum ?? 0
  const freightCount = metrics.freight_value?.count ?? 0
  const merch = metrics.merchandise_value?.sum ?? 0
  const merchCount = metrics.merchandise_value?.count ?? 0
  return {
    total,
    delivered,
    active: Math.max(0, total - terminal),
    successRate: pct(delivered, total),
    avgHours: metrics.delivery_time?.average_hours ?? null,
    freight,
    freightAvg: freightCount ? freight / freightCount : null,
    merch,
    merchAvg: merchCount ? merch / merchCount : null,
  }
}

// Variação em relação ao período anterior, obtida por subtração de duas janelas móveis:
// anterior = métricas(2N dias) − métricas(N dias). Somas e contagens são aditivas.
export function derivePrevious(current, doubled) {
  if (!current || !doubled) return null
  const prevTotal = (doubled.total_deliveries ?? 0) - (current.total_deliveries ?? 0)
  if (prevTotal <= 0) return null
  const delivered = statusCount(doubled, 'entregue') - statusCount(current, 'entregue')
  const freight = (doubled.freight_value?.sum ?? 0) - (current.freight_value?.sum ?? 0)
  const merch = (doubled.merchandise_value?.sum ?? 0) - (current.merchandise_value?.sum ?? 0)
  const nDone = (doubled.delivery_time?.sample_size ?? 0) - (current.delivery_time?.sample_size ?? 0)
  const secDone =
    (doubled.delivery_time?.average_seconds ?? 0) * (doubled.delivery_time?.sample_size ?? 0) -
    (current.delivery_time?.average_seconds ?? 0) * (current.delivery_time?.sample_size ?? 0)
  return {
    total: prevTotal,
    successRate: pct(delivered, prevTotal),
    freight,
    merch,
    avgHours: nDone > 0 ? secDone / nDone / 3600 : null,
  }
}

// Variação relativa em % (null se não houver base de comparação).
export function relChange(now, before) {
  if (now === null || now === undefined || before === null || before === undefined || before === 0) return null
  return ((now - before) / Math.abs(before)) * 100
}

// ---------------------------------------------------------------------------
// Agregações sobre a amostra de entregas
// ---------------------------------------------------------------------------
// total = delivered + critical + cancelled + inProgress (partição, sem sobreposição)
function emptyBucket() {
  return { total: 0, delivered: 0, critical: 0, cancelled: 0, inProgress: 0 }
}

function addToBucket(bucket, status, overdue) {
  bucket.total += 1
  if (status === 'entregue') bucket.delivered += 1
  else if (CRITICAL.has(status) || overdue) bucket.critical += 1
  else if (status === 'cancelada') bucket.cancelled += 1
  else bucket.inProgress += 1
}

function rank(map, limit) {
  return [...map.values()].sort((a, b) => b.total - a.total || a.key.localeCompare(b.key)).slice(0, limit)
}

export function aggregateSample(items, { today = spDate(new Date()), days = 14 } = {}) {
  const ufs = new Map()
  const cities = new Map()
  const corridors = new Map()
  const exceptions = []

  // série diária: últimos `days` dias terminando hoje
  const series = []
  const seriesIndex = new Map()
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(today, -i)
    seriesIndex.set(date, series.length)
    series.push({ date, expected: 0, delivered: 0 })
  }

  let slaBase = 0
  let slaOnTime = 0
  let overdueCount = 0

  for (const d of items) {
    const status = norm(d.status)
    const estimated = d.estimated_delivery_date ? String(d.estimated_delivery_date).slice(0, 10) : null
    const deliveredDay = d.delivered_at ? spDate(d.delivered_at) : null
    const overdue = !TERMINAL.has(status) && estimated !== null && estimated < today
    if (overdue) overdueCount += 1

    // SLA: entregue até a data prevista
    if (deliveredDay && estimated) {
      slaBase += 1
      if (deliveredDay <= estimated) slaOnTime += 1
    }

    // série diária
    if (estimated && seriesIndex.has(estimated)) series[seriesIndex.get(estimated)].expected += 1
    if (deliveredDay && seriesIndex.has(deliveredDay)) series[seriesIndex.get(deliveredDay)].delivered += 1

    // geografia (UF de destino)
    const uf = upper(d.recipient_state)
    if (uf) {
      if (!ufs.has(uf)) ufs.set(uf, { key: uf, ...emptyBucket() })
      addToBucket(ufs.get(uf), status, overdue)
      const city = String(d.recipient_city ?? '').trim()
      if (city) {
        const ckey = `${city}/${uf}`
        if (!cities.has(ckey)) cities.set(ckey, { key: ckey, city, uf, ...emptyBucket() })
        addToBucket(cities.get(ckey), status, overdue)
      }
    }

    // corredores origem → destino
    const origin = upper(d.origin_state)
    if (origin && uf) {
      const key = `${origin}>${uf}`
      if (!corridors.has(key)) corridors.set(key, { key, origin, destination: uf, ...emptyBucket() })
      addToBucket(corridors.get(key), status, overdue)
    }

    // radar de exceções
    if (CRITICAL.has(status) || overdue) {
      exceptions.push({
        ...d,
        overdue,
        overdueDays: overdue ? diffDays(today, estimated) : 0,
      })
    }
  }

  // o backend já ordena por portal_updated_at desc; mantém essa ordem no radar
  return {
    sampleSize: items.length,
    ufs,
    // uf = null -> ranking geral; uf = 'SP' -> apenas destinos naquela UF
    citiesFor: (uf, limit = 5) =>
      rank(uf ? new Map([...cities].filter(([, c]) => c.uf === uf)) : cities, limit),
    corridorsFor: (uf, limit = 5) =>
      rank(uf ? new Map([...corridors].filter(([, c]) => c.destination === uf)) : corridors, limit),
    series,
    exceptions,
    overdueCount,
    sla: { rate: pct(slaOnTime, slaBase), onTime: slaOnTime, base: slaBase },
  }
}

// Mantém na amostra apenas o que cai na janela do período (portal_updated_at >= since).
export function filterSince(items, since) {
  if (!since) return items
  const t = new Date(since).getTime()
  return items.filter((d) => {
    const u = parseTs(d.portal_updated_at)
    return u && u.getTime() >= t
  })
}
