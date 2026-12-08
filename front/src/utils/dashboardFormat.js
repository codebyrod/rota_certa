// Formatadores específicos do dashboard (pt-BR).
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const brlCompact = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 2,
})
const int = new Intl.NumberFormat('pt-BR')

const ok = (v) => v !== null && v !== undefined && !Number.isNaN(Number(v))

// Valores grandes viram "R$ 2,18 mi" para caber no cartão; o valor exato vai no title.
export function money(value) {
  if (!ok(value)) return '—'
  const n = Number(value)
  return Math.abs(n) >= 1e5 ? brlCompact.format(n) : brl.format(n)
}
export const moneyExact = (value) => (ok(value) ? brl.format(Number(value)) : '—')

export function percent(value, digits = 1) {
  if (!ok(value)) return '—'
  return `${Number(value).toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`
}

export const count = (value) => (ok(value) ? int.format(Number(value)) : '—')

// Horas -> "18 h", "2,9 dias"
export function duration(hours) {
  if (!ok(hours)) return '—'
  const h = Number(hours)
  if (h < 48) return `${h.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`
  return `${(h / 24).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dias`
}

// 'YYYY-MM-DD' -> 'dd/MM'
export function shortDay(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '')
  return m ? `${m[3]}/${m[2]}` : '—'
}

const weekdays = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
export function weekdayLabel(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '')
  if (!m) return ''
  return weekdays[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()]
}

export const UF_NAMES = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal',
  ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul',
  MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí',
  RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia',
  RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
}
