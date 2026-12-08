import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, ChevronRight } from 'lucide-react'
import StatusBadge from '../StatusBadge.jsx'
import { formatDate, formatPlace, formatRelative, formatText } from '../../utils/formatters.js'

const FILTERS = [
  { id: 'all', label: 'Todas', test: () => true },
  { id: 'overdue', label: 'Prazo vencido', test: (d) => d.overdue },
  { id: 'atrasada', label: 'Atrasadas', test: (d) => d.status === 'atrasada' },
  { id: 'com_ocorrencia', label: 'Com ocorrência', test: (d) => d.status === 'com_ocorrencia' },
  { id: 'devolvida', label: 'Devolvidas', test: (d) => d.status === 'devolvida' },
]

const LIMIT = 7

// Entregas que exigem atuação: status crítico ou prazo vencido sem conclusão.
export default function ExceptionsRadar({ items }) {
  const [filter, setFilter] = useState('all')

  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.id, items.filter(f.test).length])), [items])
  const visible = useMemo(() => items.filter(FILTERS.find((f) => f.id === filter).test).slice(0, LIMIT), [items, filter])

  return (
    <div className="radar">
      <div className="radar__filters" role="group" aria-label="Filtrar exceções">
        {FILTERS.filter((f) => f.id === 'all' || counts[f.id] > 0).map((f) => (
          <button
            key={f.id}
            type="button"
            className={`chip ${filter === f.id ? 'is-active' : ''}`}
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
          >
            {f.label} <span>{counts[f.id]}</span>
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="radar__empty">
          <CheckCircle2 size={22} aria-hidden="true" />
          <p>Nenhuma exceção no período. Operação dentro do esperado.</p>
        </div>
      ) : (
        <ul className="radar__list">
          {visible.map((d) => (
            <li key={d.tracking_code}>
              <Link to={`/entregas/${encodeURIComponent(d.tracking_code)}`} className="radar__row">
                <span className="radar__id">
                  <span className="code">{d.tracking_code}</span>
                  <small>{formatText(d.recipient_name)}</small>
                </span>
                <span className="radar__place">{formatPlace(d.recipient_city, d.recipient_state)}</span>
                <span className="radar__status">
                  <StatusBadge status={d.status} />
                  {d.overdue && <em className="overdue">{d.overdueDays}d de atraso</em>}
                </span>
                <span className="radar__when">
                  <small>Previsão</small>
                  {formatDate(d.estimated_delivery_date)}
                </span>
                <span className="radar__upd">{formatRelative(d.portal_updated_at)}</span>
                <ChevronRight size={16} className="radar__go" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
