// Formatadores pt-BR. Qualquer valor nulo/indefinido vira "—".
export const EMPTY = '—'
const TZ = 'America/Sao_Paulo'

const isEmpty = (v) => v === null || v === undefined || v === ''

// Timestamps do backend são UTC; se vierem sem sufixo de fuso, assume-se UTC.
function toDate(value) {
  if (isEmpty(value)) return null
  const raw = String(value)
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(raw)
  const date = new Date(hasZone ? raw : `${raw}Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: TZ,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

// DD/MM/AAAA HH:mm no fuso America/Sao_Paulo
export function formatDateTime(value) {
  const date = toDate(value)
  if (!date) return EMPTY
  const p = Object.fromEntries(dateTimeFormatter.formatToParts(date).map((x) => [x.type, x.value]))
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`
}

// YYYY-MM-DD -> DD/MM/AAAA sem passar por Date (evita deslocar o dia por fuso).
export function formatDate(value) {
  if (isEmpty(value)) return EMPTY
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value))
  if (!match) return EMPTY
  return `${match[3]}/${match[2]}/${match[1]}`
}

const currencyFormatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export function formatCurrency(value) {
  if (isEmpty(value) || Number.isNaN(Number(value))) return EMPTY
  return currencyFormatter.format(Number(value))
}

const weightFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })
export function formatWeight(value) {
  if (isEmpty(value) || Number.isNaN(Number(value))) return EMPTY
  return `${weightFormatter.format(Number(value))} kg`
}

const integerFormatter = new Intl.NumberFormat('pt-BR')
export function formatInteger(value) {
  if (isEmpty(value) || Number.isNaN(Number(value))) return EMPTY
  return integerFormatter.format(Number(value))
}

export function formatText(value) {
  return isEmpty(value) ? EMPTY : String(value)
}

// "Cidade/UF" tolerando partes ausentes
export function formatPlace(city, state) {
  if (isEmpty(city) && isEmpty(state)) return EMPTY
  if (isEmpty(state)) return String(city)
  if (isEmpty(city)) return String(state)
  return `${city}/${state}`
}

export function formatRelative(value, now = Date.now()) {
  const date = toDate(value)
  if (!date) return EMPTY
  const seconds = Math.max(0, Math.round((now - date.getTime()) / 1000))
  if (seconds < 10) return 'agora mesmo'
  if (seconds < 60) return `há ${seconds} s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `há ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `há ${hours} h`
  return formatDateTime(value)
}
