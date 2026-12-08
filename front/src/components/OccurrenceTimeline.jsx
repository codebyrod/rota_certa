import { Check } from 'lucide-react'
import { formatDateTime, formatText } from '../utils/formatters.js'
import { prettify } from '../utils/statusMap.js'

export default function OccurrenceTimeline({ occurrences }) {
  if (!occurrences || occurrences.length === 0) {
    return <p className="inline-note">Nenhuma ocorrência registrada para esta entrega.</p>
  }
  // O backend já envia da mais recente para a mais antiga; ordena por garantia.
  const sorted = [...occurrences].sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at))

  return (
    <ol className="timeline">
      {sorted.map((o, index) => (
        <li key={o.id} className={`timeline__item ${index === 0 ? 'is-latest' : ''}`}>
          <span className="timeline__node" aria-hidden="true">
            {index === 0 && <Check size={12} strokeWidth={3} />}
          </span>
          <div className="timeline__body">
            <p className="timeline__title">{o.description || prettify(o.type)}</p>
            <p className="timeline__meta">
              <time dateTime={o.occurred_at}>{formatDateTime(o.occurred_at)}</time>
              <span>{formatText(o.location)}</span>
            </p>
            <span className="timeline__type" title="Tipo da ocorrência">
              {formatText(o.type)}
            </span>
          </div>
        </li>
      ))}
    </ol>
  )
}
