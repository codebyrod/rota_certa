import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, PackageX, RefreshCw } from 'lucide-react'
import { api } from '../api/client.js'
import StatusBadge from '../components/StatusBadge.jsx'
import OccurrenceTimeline from '../components/OccurrenceTimeline.jsx'
import { usePolling } from '../hooks/usePolling.js'
import { getStatusInfo } from '../utils/statusMap.js'
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatInteger,
  formatPlace,
  formatText,
  formatWeight,
} from '../utils/formatters.js'

function Field({ label, children }) {
  return (
    <div className="field-item">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function Section({ title, children }) {
  return (
    <section className="info-section">
      <h2 className="info-section__title">{title}</h2>
      <dl className="info-section__grid">{children}</dl>
    </section>
  )
}

export default function DeliveryDetailPage() {
  const { trackingCode } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [view, setView] = useState({ state: 'loading', data: null, error: null })
  const [refreshFailed, setRefreshFailed] = useState(false)
  const requestId = useRef(0)

  const load = useCallback(
    async ({ silent = false } = {}) => {
      const id = ++requestId.current
      if (!silent) setView({ state: 'loading', data: null, error: null })
      try {
        const data = await api.getDelivery(trackingCode)
        if (id !== requestId.current) return
        setView({ state: 'ready', data, error: null })
        setRefreshFailed(false)
      } catch (error) {
        if (id !== requestId.current) return
        if (silent) {
          setRefreshFailed(true)
        } else {
          setView({ state: error.status === 404 ? 'notfound' : 'error', data: null, error })
        }
      }
    },
    [trackingCode],
  )

  useEffect(() => {
    load()
  }, [load])
  usePolling(() => load({ silent: true }))

  // Preserva o histórico: volta para a lista com os filtros da URL anterior.
  const goBack = () => (location.key !== 'default' ? navigate(-1) : navigate('/entregas'))

  const backButton = (
    <button type="button" className="back-link" onClick={goBack}>
      <ArrowLeft size={16} aria-hidden="true" />
      Voltar para entregas
    </button>
  )

  if (view.state === 'loading') {
    return (
      <div className="page" aria-busy="true">
        {backButton}
        <div className="panel detail-skeleton">
          <span className="skeleton skeleton--lg" />
          <span className="skeleton" />
          <span className="skeleton" />
          <span className="skeleton skeleton--lg" />
        </div>
      </div>
    )
  }

  if (view.state === 'notfound') {
    return (
      <div className="page">
        {backButton}
        <div className="state-panel">
          <PackageX size={22} aria-hidden="true" />
          <h1 className="state-panel__title">Entrega não encontrada</h1>
          <p className="state-panel__text">
            Não existe entrega com o código <span className="code">{trackingCode}</span> na base local.
          </p>
          <Link className="btn btn--primary" to="/entregas">
            Voltar para a lista
          </Link>
        </div>
      </div>
    )
  }

  if (view.state === 'error') {
    return (
      <div className="page">
        {backButton}
        <div className="state-panel state-panel--error" role="alert">
          <AlertTriangle size={22} aria-hidden="true" />
          <h1 className="state-panel__title">Não foi possível carregar a entrega</h1>
          <p className="state-panel__text">{view.error?.message}</p>
          <button type="button" className="btn btn--primary" onClick={() => load()}>
            Tentar novamente
          </button>
        </div>
      </div>
    )
  }

  const d = view.data
  const info = getStatusInfo(d.status)
  const canal = d.raw_payload?.canal_venda

  return (
    <div className="page">
      {backButton}

      <header className="detail-head panel">
        <div className="detail-head__main">
          <p className="detail-head__eyebrow">Entrega</p>
          <h1 className="detail-head__code code">{d.tracking_code}</h1>
          <div className="detail-head__status">
            <StatusBadge status={d.status} />
            <span className="detail-head__raw">no portal: {formatText(info.raw)}</span>
          </div>
        </div>
        <dl className="detail-head__dates">
          <div>
            <dt>Criada no portal</dt>
            <dd>{formatDateTime(d.portal_created_at)}</dd>
          </div>
          <div>
            <dt>Última atualização</dt>
            <dd>{formatDateTime(d.portal_updated_at)}</dd>
          </div>
        </dl>
        <div className="route" aria-label={`Rota de ${formatPlace(d.origin_city, d.origin_state)} para ${formatPlace(d.recipient_city, d.recipient_state)}`}>
          <div className="route__end">
            <span className="route__label">Origem</span>
            <span className="route__place">{formatPlace(d.origin_city, d.origin_state)}</span>
          </div>
          <span className="route__line" aria-hidden="true" />
          <div className="route__end route__end--dest">
            <span className="route__label">Destino</span>
            <span className="route__place">{formatPlace(d.recipient_city, d.recipient_state)}</span>
          </div>
        </div>
      </header>

      {d.details_synced_at === null && (
        <p className="inline-note inline-note--info" role="status">
          <RefreshCw size={14} aria-hidden="true" />
          O histórico detalhado desta entrega está sendo sincronizado em segundo plano. A linha do
          tempo aparece aqui automaticamente assim que terminar.
        </p>
      )}

      {refreshFailed && (
        <p className="inline-note inline-note--warn" role="status">
          Não foi possível atualizar agora. Exibindo os últimos dados carregados.
        </p>
      )}

      <div className="detail-grid">
        <div className="panel info">
          <Section title="Identificação">
            <Field label="Nota fiscal">{formatText(d.invoice_number)}</Field>
            <Field label="Pedido">{formatText(d.order_number)}</Field>
            <Field label="Canal de venda">{formatText(canal)}</Field>
          </Section>
          <Section title="Rota">
            <Field label="Unidade de origem">{formatPlace(d.origin_city, d.origin_state)}</Field>
            <Field label="Destinatário">{formatText(d.recipient_name)}</Field>
            <Field label="Cidade de destino">{formatPlace(d.recipient_city, d.recipient_state)}</Field>
          </Section>
          <Section title="Carga e valores">
            <Field label="Peso">{formatWeight(d.weight_kg)}</Field>
            <Field label="Volumes">{formatInteger(d.volumes)}</Field>
            <Field label="Valor da mercadoria">{formatCurrency(d.merchandise_value)}</Field>
            <Field label="Valor do frete">{formatCurrency(d.freight_value)}</Field>
          </Section>
          <Section title="Prazos">
            <Field label="Previsão de entrega">{formatDate(d.estimated_delivery_date)}</Field>
            <Field label="Entregue em">{d.delivered_at ? formatDateTime(d.delivered_at) : 'Ainda não entregue'}</Field>
          </Section>
        </div>

        <section className="panel timeline-panel" aria-labelledby="titulo-ocorrencias">
          <h2 id="titulo-ocorrencias" className="info-section__title">
            Histórico de ocorrências
          </h2>
          <OccurrenceTimeline occurrences={d.occurrences} />
        </section>
      </div>
    </div>
  )
}
