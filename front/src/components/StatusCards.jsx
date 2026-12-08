import { formatInteger } from '../utils/formatters.js'
import { getStatusInfo, statusSortIndex } from '../utils/statusMap.js'

export default function StatusCards({ summary, activeStatus, onSelect, loading, error }) {
  if (loading) {
    return (
      <div className="status-cards" aria-busy="true" aria-label="Carregando resumo por status">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="status-card status-card--skeleton">
            <span className="skeleton skeleton--sm" />
            <span className="skeleton skeleton--lg" />
          </div>
        ))}
      </div>
    )
  }
  if (error || !summary) {
    return <p className="inline-note">Não foi possível carregar o resumo por status.</p>
  }

  const items = [...summary.items].sort(
    (a, b) => statusSortIndex(a.status) - statusSortIndex(b.status) || b.count - a.count,
  )

  return (
    <div className="status-cards" role="group" aria-label="Filtrar por status">
      <button
        type="button"
        className={`status-card status-card--all ${activeStatus === '' ? 'is-active' : ''}`}
        aria-pressed={activeStatus === ''}
        onClick={() => onSelect('')}
      >
        <span className="status-card__label">Todas</span>
        <span className="status-card__count">{formatInteger(summary.total)}</span>
      </button>
      {items.map((item) => {
        const info = getStatusInfo(item.status)
        const active = activeStatus === item.status
        return (
          <button
            key={item.status}
            type="button"
            className={`status-card status-card--${info.tone} ${active ? 'is-active' : ''}`}
            aria-pressed={active}
            onClick={() => onSelect(item.status)}
            title={`Status no portal: ${item.status}`}
          >
            <span className="status-card__label">
              <span className="status-card__dot" aria-hidden="true" />
              {info.label}
            </span>
            <span className="status-card__count">{formatInteger(item.count)}</span>
          </button>
        )
      })}
    </div>
  )
}
