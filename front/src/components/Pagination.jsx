import { ArrowLeft, ArrowRight } from 'lucide-react'
import { formatInteger } from '../utils/formatters.js'

// 1 … 4 5 6 … 12 (sempre mostra a primeira, a última e a vizinhança da página atual)
function buildPageList(page, totalPages) {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1)
  const pages = new Set([1, totalPages, page - 1, page, page + 1])
  if (page <= 3) [2, 3, 4].forEach((n) => pages.add(n))
  if (page >= totalPages - 2) [totalPages - 3, totalPages - 2, totalPages - 1].forEach((n) => pages.add(n))
  const sorted = [...pages].filter((n) => n >= 1 && n <= totalPages).sort((a, b) => a - b)
  const list = []
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) list.push(`gap-${n}`)
    list.push(n)
  })
  return list
}

export default function Pagination({ page, pageSize, total, totalPages, onChange, disabled }) {
  if (!total) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)
  const pages = buildPageList(page, totalPages)
  return (
    <nav className="pagination" aria-label="Paginação">
      <p className="pagination__info" aria-live="polite">
        Mostrando {formatInteger(from)}–{formatInteger(to)} de {formatInteger(total)} entregas
      </p>
      <div className="pagination__controls">
        <button type="button" className="pg-btn" onClick={() => onChange(page - 1)} disabled={disabled || page <= 1}>
          <ArrowLeft size={14} aria-hidden="true" />
          Anterior
        </button>
        <span className="pagination__page">
          Página {formatInteger(page)} de {formatInteger(totalPages)}
        </span>
        <ol className="pagination__pages">
          {pages.map((item) =>
            typeof item === 'string' ? (
              <li key={item} className="pagination__gap" aria-hidden="true">
                …
              </li>
            ) : (
              <li key={item}>
                <button
                  type="button"
                  className="pg-btn"
                  onClick={() => onChange(item)}
                  disabled={disabled}
                  aria-current={item === page ? 'page' : undefined}
                  aria-label={`Página ${item}`}
                >
                  {formatInteger(item)}
                </button>
              </li>
            ),
          )}
        </ol>
        <button
          type="button"
          className="pg-btn"
          onClick={() => onChange(page + 1)}
          disabled={disabled || page >= totalPages}
        >
          Próximo
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
    </nav>
  )
}
