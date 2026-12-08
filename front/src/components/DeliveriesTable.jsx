import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, SearchX } from 'lucide-react'
import StatusBadge from './StatusBadge.jsx'
import { formatDate, formatDateTime, formatPlace, formatText } from '../utils/formatters.js'
import { DELIVERY_COLUMNS } from '../utils/exportDeliveries.js'

const COLUMNS = DELIVERY_COLUMNS

function SkeletonRows() {
  return Array.from({ length: 8 }).map((_, row) => (
    <tr key={row} className="row--skeleton" aria-hidden="true">
      {COLUMNS.map((c) => (
        <td key={c} data-label={c}>
          <span className="skeleton" />
        </td>
      ))}
    </tr>
  ))
}

export default function DeliveriesTable({ state, items, error, onRetry, hasFilters, onClear }) {
  const navigate = useNavigate()

  if (state === 'error') {
    return (
      <div className="state-panel state-panel--error" role="alert">
        <AlertTriangle size={22} aria-hidden="true" />
        <h2 className="state-panel__title">Não foi possível carregar as entregas</h2>
        <p className="state-panel__text">{error?.message || 'Ocorreu um erro inesperado.'}</p>
        <button type="button" className="btn btn--primary" onClick={onRetry}>
          Tentar novamente
        </button>
      </div>
    )
  }

  if (state === 'ready' && items.length === 0) {
    return (
      <div className="state-panel">
        <SearchX size={22} aria-hidden="true" />
        <h2 className="state-panel__title">Nenhuma entrega encontrada</h2>
        <p className="state-panel__text">
          {hasFilters ? 'Nenhum registro corresponde à busca ou ao filtro atual.' : 'Ainda não há entregas na base local.'}
        </p>
        {hasFilters && (
          <button type="button" className="btn btn--primary" onClick={onClear}>
            Limpar filtros
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="table-wrap">
      <table className="table" aria-busy={state === 'loading'}>
        <caption className="sr-only">Lista de entregas</caption>
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {state === 'loading' ? (
            <SkeletonRows />
          ) : (
            items.map((d) => (
              <tr
                key={d.tracking_code}
                className="row--link"
                onClick={(e) => {
                  if (e.target.closest('a')) return
                  navigate(`/entregas/${encodeURIComponent(d.tracking_code)}`)
                }}
              >
                <td data-label={COLUMNS[0]}>
                  <Link className="code" to={`/entregas/${encodeURIComponent(d.tracking_code)}`}>
                    {d.tracking_code}
                  </Link>
                </td>
                <td data-label={COLUMNS[1]}>
                  <span className="cell-main">NF {formatText(d.invoice_number)}</span>
                  <span className="cell-sub">{formatText(d.order_number)}</span>
                </td>
                <td data-label={COLUMNS[2]}>
                  <span className="cell-main">{formatText(d.recipient_name)}</span>
                  <span className="cell-sub">{formatPlace(d.recipient_city, d.recipient_state)}</span>
                </td>
                <td data-label={COLUMNS[3]}>{formatPlace(d.origin_city, d.origin_state)}</td>
                <td data-label={COLUMNS[4]}>
                  <StatusBadge status={d.status} />
                </td>
                <td data-label={COLUMNS[5]}>
                  <span className="cell-main">{formatDate(d.estimated_delivery_date)}</span>
                  {d.delivered_at && <span className="cell-sub">Entregue em {formatDateTime(d.delivered_at)}</span>}
                </td>
                <td data-label={COLUMNS[6]}>{formatDateTime(d.portal_updated_at)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}
