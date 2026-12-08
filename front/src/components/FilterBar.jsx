import { FileSpreadsheet, FileText, Loader2, Search, X } from 'lucide-react'
import { getStatusInfo, statusSortIndex } from '../utils/statusMap.js'

export default function FilterBar({
  text,
  onTextChange,
  status,
  onStatusChange,
  statuses,
  hasFilters,
  onClear,
  onExport,
  exporting = null, // null | 'csv' | 'pdf'
  exportDisabled = false,
  showStatus = true,
}) {
  const options = [...statuses].sort((a, b) => statusSortIndex(a) - statusSortIndex(b))
  // Mantém a opção selecionada visível mesmo que o status não esteja mais na lista.
  if (status && !options.includes(status)) options.push(status)

  const busy = exporting !== null

  return (
    <form className="filter-bar" role="search" onSubmit={(e) => e.preventDefault()}>
      <div className="field field--grow">
        <label htmlFor="busca">Buscar entrega</label>
        <div className="input-wrap">
          <Search size={16} aria-hidden="true" />
          <input
            id="busca"
            type="search"
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
            placeholder="Código de rastreio, nota fiscal ou destinatário"
            autoComplete="off"
          />
        </div>
      </div>
      {showStatus && (
      <div className="field">
        <label htmlFor="filtro-status">Situação</label>
        <select id="filtro-status" value={status} onChange={(e) => onStatusChange(e.target.value)}>
          <option value="">Todas as situações</option>
          {options.map((s) => (
            <option key={s} value={s}>
              {getStatusInfo(s).label}
            </option>
          ))}
        </select>
      </div>
      )}
      {hasFilters && (
        <button type="button" className="btn btn--ghost filter-bar__clear" onClick={onClear}>
          <X size={16} aria-hidden="true" />
          Limpar filtros
        </button>
      )}
      {onExport && (
        <div className="filter-bar__actions" role="group" aria-label="Exportar lista">
          <button
            type="button"
            className="btn btn--export"
            onClick={() => onExport('csv')}
            disabled={busy || exportDisabled}
            aria-busy={exporting === 'csv'}
          >
            {exporting === 'csv' ? (
              <Loader2 size={16} className="spin" aria-hidden="true" />
            ) : (
              <FileSpreadsheet size={16} aria-hidden="true" />
            )}
            {exporting === 'csv' ? 'Exportando...' : 'Exportar CSV'}
          </button>
          <button
            type="button"
            className="btn btn--export"
            onClick={() => onExport('pdf')}
            disabled={busy || exportDisabled}
            aria-busy={exporting === 'pdf'}
          >
            {exporting === 'pdf' ? (
              <Loader2 size={16} className="spin" aria-hidden="true" />
            ) : (
              <FileText size={16} aria-hidden="true" />
            )}
            {exporting === 'pdf' ? 'Exportando...' : 'Exportar PDF'}
          </button>
        </div>
      )}
    </form>
  )
}
