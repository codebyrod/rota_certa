// Tradução de status crus do portal para rótulo amigável + tom semântico.
// Tons: green, blue, gray, amber, orange, red (ver .badge--* em index.css).
const STATUS_MAP = {
  entregue: { label: 'Entregue', tone: 'green' },
  em_transito: { label: 'Em trânsito', tone: 'blue' },
  em_transferencia: { label: 'Em transferência', tone: 'blue' },
  coletado: { label: 'Coletado', tone: 'blue' },
  coletada: { label: 'Coletada', tone: 'blue' },
  aguardando_coleta: { label: 'Aguardando coleta', tone: 'gray' },
  saiu_para_entrega: { label: 'Saiu para entrega', tone: 'amber' },
  atrasada: { label: 'Atrasada', tone: 'amber' },
  com_ocorrencia: { label: 'Com ocorrência', tone: 'red' },
  ocorrencia: { label: 'Ocorrência', tone: 'red' },
  em_rota_entrega: { label: 'Em rota de entrega', tone: 'amber' },
  devolvida: { label: 'Devolvida', tone: 'orange' },
  cancelada: { label: 'Cancelada', tone: 'red' },
}

// Ordem de exibição dos cartões (fluxo da entrega); status novos vão para o fim.
const ORDER = [
  'aguardando_coleta',
  'coletado',
  'coletada',
  'em_transferencia',
  'em_transito',
  'saiu_para_entrega',
  'em_rota_entrega',
  'entregue',
  'atrasada',
  'com_ocorrencia',
  'ocorrencia',
  'devolvida',
  'cancelada',
]

// Atalhos da sidebar (submenu de Entregas). Cada grupo vira um filtro ?status=a,b
// (a API aceita vários status separados por vírgula).
export const DELIVERY_GROUPS = [
  { key: 'em-transferencia', label: 'Em transferência', statuses: ['em_transferencia'] },
  { key: 'devolvidas-canceladas', label: 'Devolvidas / Canceladas', statuses: ['devolvida', 'cancelada'] },
  { key: 'coletadas', label: 'Coletadas', statuses: ['coletada', 'coletado'] },
  { key: 'ocorrencias', label: 'Ocorrências', statuses: ['com_ocorrencia', 'ocorrencia'] },
]

export const groupStatusValue = (group) => group.statuses.join(',')

export function findGroupByStatus(raw) {
  // Ignora a ordem dos status (?status=a,b equivale a ?status=b,a).
  const key = (list) => [...list].sort().join(',')
  const parts = String(raw ?? '').split(',').map((v) => v.trim().toLowerCase()).filter(Boolean)
  if (parts.length === 0) return null
  return DELIVERY_GROUPS.find((g) => key(g.statuses) === key(parts)) || null
}

// "status_novo" -> "Status novo"
export function prettify(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === '') return '—'
  const text = String(raw).replace(/_/g, ' ').trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const normalize = (raw) => String(raw ?? '').trim().toLowerCase()

export function getStatusInfo(raw) {
  const group = findGroupByStatus(raw)
  if (group && group.statuses.length > 1) return { label: group.label, tone: 'gray', raw }
  const known = STATUS_MAP[normalize(raw)]
  if (known) return { ...known, raw }
  return { label: prettify(raw), tone: 'gray', raw }
}

export function statusSortIndex(raw) {
  const index = ORDER.indexOf(normalize(raw))
  return index === -1 ? ORDER.length : index
}
