// Exportação da lista de entregas em CSV e PDF.
// Usa os mesmos rótulos de coluna e as mesmas funções de formatação da tabela
// (formatters.js / statusMap.js), então o arquivo sempre espelha o que a tela mostra.
import { api } from '../api/client.js'
import { formatDate, formatDateTime, formatPlace, formatText } from './formatters.js'
import { getStatusInfo } from './statusMap.js'

// Fonte única dos rótulos: a tabela (DeliveriesTable.jsx) importa esta lista.
export const DELIVERY_COLUMNS = [
  'Código de rastreio',
  'NF / Pedido',
  'Destinatário',
  'Origem',
  'Situação',
  'Previsão / Entrega',
  'Última atualização',
]

// Uma entrega -> uma linha de textos, na mesma ordem e com o mesmo conteúdo das células da tabela.
// Células com duas linhas na tela (principal + secundária) usam "\n" entre elas.
export function deliveryToRow(d) {
  return [
    d.tracking_code,
    `NF ${formatText(d.invoice_number)}\n${formatText(d.order_number)}`,
    `${formatText(d.recipient_name)}\n${formatPlace(d.recipient_city, d.recipient_state)}`,
    formatPlace(d.origin_city, d.origin_state),
    getStatusInfo(d.status).label,
    d.delivered_at
      ? `${formatDate(d.estimated_delivery_date)}\nEntregue em ${formatDateTime(d.delivered_at)}`
      : formatDate(d.estimated_delivery_date),
    formatDateTime(d.portal_updated_at),
  ].map((cell) => (cell === null || cell === undefined ? '' : String(cell)))
}

// ---------------------------------------------------------------------------
// Busca de todos os registros da consulta filtrada atual
// ---------------------------------------------------------------------------
const FETCH_PAGE_SIZE = 100 // máximo aceito por /api/deliveries
const MAX_PAGES = 200 // trava de segurança (20 mil registros)

export async function fetchAllDeliveries({ status = '', q = '' } = {}) {
  const byCode = new Map()
  let page = 1
  let totalPages = 1
  do {
    const data = await api.getDeliveries({ page, pageSize: FETCH_PAGE_SIZE, status, q })
    ;(data?.items || []).forEach((item) => byCode.set(item.tracking_code, item))
    totalPages = data?.total_pages ?? 1
    page += 1
  } while (page <= totalPages && page <= MAX_PAGES)
  return [...byCode.values()]
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
const dateOnlyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function exportFilename(extension, now = new Date()) {
  return `rotacerta-entregas-${dateOnlyFormatter.format(now)}.${extension}`
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ---------------------------------------------------------------------------
// CSV (separador ";" + BOM UTF-8 para abrir direto no Excel em português)
// ---------------------------------------------------------------------------
const CSV_SEPARATOR = ';'

function escapeCsv(value) {
  const text = String(value ?? '')
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function buildCsv(items) {
  const lines = [DELIVERY_COLUMNS, ...items.map(deliveryToRow)].map((row) => row.map(escapeCsv).join(CSV_SEPARATOR))
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

export function exportToCsv(items) {
  const blob = new Blob([buildCsv(items)], { type: 'text/csv;charset=utf-8;' })
  downloadBlob(blob, exportFilename('csv'))
}

// ---------------------------------------------------------------------------
// PDF (A4 paisagem, minimalista) — jsPDF é carregado só quando o usuário exporta
// ---------------------------------------------------------------------------
const hex = (value) => [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16)]
const INK = hex('#0f172a')
const MUTED = hex('#64748b')
const HEAD_BG = hex('#f8fafc')
const LINE_STRONG = hex('#e5e7eb')
const LINE_SOFT = hex('#e2e8f0')

function describeFilters({ statusLabel = '', q = '' } = {}) {
  const parts = []
  if (statusLabel) parts.push(`Situação: ${statusLabel}`)
  if (q) parts.push(`Busca: "${q}"`)
  return parts.length ? parts.join('  ·  ') : 'nenhum'
}

export async function buildPdf(items, filters = {}) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })
  const margin = 40
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()

  // Cabeçalho do documento
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.setTextColor(...INK)
  doc.text('RotaCerta — Relatório de Entregas', margin, 46)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...MUTED)
  doc.text(`Emitido em ${formatDateTime(new Date().toISOString())}  ·  ${items.length} entrega${items.length === 1 ? '' : 's'}`, margin, 64)
  doc.text(`Filtros aplicados: ${describeFilters(filters)}`, margin, 78)

  autoTable(doc, {
    startY: 96,
    margin: { top: margin, right: margin, bottom: 48, left: margin },
    head: [DELIVERY_COLUMNS],
    body: items.map(deliveryToRow),
    theme: 'plain',
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      textColor: INK,
      cellPadding: { top: 7, right: 6, bottom: 7, left: 6 },
      lineWidth: 0,
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: HEAD_BG,
      textColor: MUTED,
      fontStyle: 'bold',
      fontSize: 8,
      cellPadding: { top: 8, right: 6, bottom: 8, left: 6 },
    },
    columnStyles: {
      0: { fontStyle: 'bold' }, // código de rastreio em destaque
    },
    // Só divisórias horizontais finas (sem linhas verticais)
    didDrawCell: (data) => {
      const { cell, section } = data
      const strong = section === 'head'
      doc.setDrawColor(...(strong ? LINE_STRONG : LINE_SOFT))
      doc.setLineWidth(strong ? 0.8 : 0.4)
      doc.line(cell.x, cell.y + cell.height, cell.x + cell.width, cell.y + cell.height)
    },
  })

  // Rodapé com numeração em todas as páginas
  const totalPages = doc.getNumberOfPages()
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...MUTED)
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i)
    doc.text('RotaCerta', margin, pageHeight - 24)
    doc.text(`Página ${i} de ${totalPages}`, pageWidth - margin, pageHeight - 24, { align: 'right' })
  }

  return doc
}

export async function exportToPdf(items, filters = {}) {
  const doc = await buildPdf(items, filters)
  doc.save(exportFilename('pdf'))
}
