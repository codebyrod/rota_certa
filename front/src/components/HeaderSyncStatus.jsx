import { useEffect, useState } from 'react'
import { formatDateTime, formatInteger, formatRelative } from '../utils/formatters.js'

function resolveState(online, sync) {
  if (online === null) return { tone: 'gray', label: 'Verificando…' }
  if (!online) return { tone: 'red', label: 'API indisponível' }
  if (sync && sync.initial_load_completed === false) return { tone: 'amber', label: 'Carga inicial em andamento' }
  return { tone: 'green', label: 'Sincronizado' }
}

export default function HeaderSyncStatus({ online, sync }) {
  // Re-renderiza a cada 10 s para manter o "há X min" correto entre os ciclos de polling.
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10000)
    return () => clearInterval(timer)
  }, [])

  const state = resolveState(online, sync)
  const lastRun = sync?.last_run_at
  const watermark = sync?.last_watermark_at

  return (
    <div className="sync" role="group" aria-label="Estado da sincronização">
      <span className={`sync__pill sync__pill--${state.tone}`}>
        <span className="sync__dot" aria-hidden="true" />
        {state.label}
      </span>
      <dl className="sync__facts">
        <div title={lastRun ? `Última verificação do coletor: ${formatDateTime(lastRun)}` : undefined}>
          <dt>Última verificação</dt>
          <dd>{formatRelative(lastRun, now)}</dd>
        </div>
        <div>
          <dt>Última alteração no portal</dt>
          <dd>{formatDateTime(watermark)}</dd>
        </div>
        <div>
          <dt>Entregas na base</dt>
          <dd>{formatInteger(sync?.total_deliveries)}</dd>
        </div>
      </dl>
    </div>
  )
}
