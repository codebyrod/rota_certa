import { ArrowDownRight, ArrowUpRight, Boxes, CircleDollarSign, Minus, Timer, Truck } from 'lucide-react'
import { count, duration, money, moneyExact, percent } from '../../utils/dashboardFormat.js'
import { relChange } from '../../utils/dashboardData.js'

// Chip de variação. `invert`: quando menor é melhor (tempo de trânsito). `points`: diferença em p.p.
function Delta({ value, invert = false, points = false }) {
  if (value === null || value === undefined || Number.isNaN(value)) return null
  const flat = Math.abs(value) < 0.05
  const good = invert ? value < 0 : value > 0
  const tone = flat ? 'flat' : good ? 'good' : 'bad'
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight
  const text = points
    ? `${Math.abs(value).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} p.p.`
    : percent(Math.abs(value))
  return (
    <span className={`delta delta--${tone}`} title="Comparado ao período anterior de mesma duração">
      <Icon size={13} aria-hidden="true" />
      {text}
      <span className="delta__ctx">vs. período anterior</span>
    </span>
  )
}

// Anel de progresso em SVG puro (sem biblioteca).
function Ring({ value, size = 84, stroke = 9 }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = Math.max(0, Math.min(100, value ?? 0))
  return (
    <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${percent(pct)} de entregas concluídas`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.12)" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--green-300)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${(pct / 100) * c} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dasharray .6s ease' }}
      />
    </svg>
  )
}

function Skeleton() {
  return (
    <div className="kpi-grid" aria-busy="true" aria-label="Carregando indicadores">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className={`kpi ${i === 0 ? 'kpi--hero' : ''}`}>
          <span className="skeleton skeleton--sm" />
          <span className="skeleton skeleton--lg" />
          <span className="skeleton skeleton--sm" />
        </div>
      ))}
    </div>
  )
}

export default function KpiCards({ loading, kpis, previous, geo }) {
  if (loading || !kpis) return <Skeleton />

  const rateDelta =
    previous && kpis.successRate !== null && previous.successRate !== null
      ? kpis.successRate - previous.successRate
      : null
  const freightDelta = previous ? relChange(kpis.freight, previous.freight) : null
  const merchDelta = previous ? relChange(kpis.merch, previous.merch) : null
  const timeDelta = previous ? relChange(kpis.avgHours, previous.avgHours) : null
  const sla = geo?.sla

  return (
    <section className="kpi-grid" aria-label="Indicadores executivos">
      {/* 1. Taxa de entrega — cartão de destaque */}
      <article className="kpi kpi--hero">
        <header className="kpi__head">
          <h2 className="kpi__label">Taxa de entrega</h2>
          <span className="kpi__icon kpi__icon--on-dark" aria-hidden="true">
            <Truck size={16} />
          </span>
        </header>
        <div className="kpi__hero-body">
          <div>
            <p className="kpi__value">{percent(kpis.successRate)}</p>
            <p className="kpi__sub">
              {count(kpis.delivered)} entregues de {count(kpis.total)}
            </p>
          </div>
          <Ring value={kpis.successRate} />
        </div>
        <footer className="kpi__foot">
          <span className="pill pill--on-dark">
            <span className="pill__dot" aria-hidden="true" />
            {count(kpis.active)} em trânsito ativo
          </span>
          <Delta value={rateDelta} points />
        </footer>
      </article>

      {/* 2. SLA */}
      <article className="kpi">
        <header className="kpi__head">
          <h2 className="kpi__label">Eficiência de prazo (SLA)</h2>
          <span className="kpi__icon kpi__icon--green" aria-hidden="true">
            <Timer size={16} />
          </span>
        </header>
        <p className="kpi__value">{percent(sla?.rate)}</p>
        <div className="bar" role="presentation">
          <span className="bar__fill" style={{ width: `${Math.min(100, sla?.rate ?? 0)}%` }} />
        </div>
        <p className="kpi__sub">
          {sla?.base ? `${count(sla.onTime)} de ${count(sla.base)} entregues no prazo` : 'Sem entregas concluídas na amostra'}
        </p>
        <footer className="kpi__foot">
          <span className="kpi__meta">
            Trânsito médio <strong>{duration(kpis.avgHours)}</strong>
          </span>
          <Delta value={timeDelta} invert />
        </footer>
      </article>

      {/* 3. Frete */}
      <article className="kpi">
        <header className="kpi__head">
          <h2 className="kpi__label">Receita de frete</h2>
          <span className="kpi__icon kpi__icon--blue" aria-hidden="true">
            <CircleDollarSign size={16} />
          </span>
        </header>
        <p className="kpi__value" title={moneyExact(kpis.freight)}>
          {money(kpis.freight)}
        </p>
        <p className="kpi__sub">
          Ticket médio <strong>{moneyExact(kpis.freightAvg)}</strong> por entrega
        </p>
        <footer className="kpi__foot">
          <Delta value={freightDelta} />
        </footer>
      </article>

      {/* 4. Mercadorias */}
      <article className="kpi">
        <header className="kpi__head">
          <h2 className="kpi__label">Valor movimentado</h2>
          <span className="kpi__icon kpi__icon--amber" aria-hidden="true">
            <Boxes size={16} />
          </span>
        </header>
        <p className="kpi__value" title={moneyExact(kpis.merch)}>
          {money(kpis.merch)}
        </p>
        <p className="kpi__sub">
          Em mercadorias · ticket médio <strong>{money(kpis.merchAvg)}</strong>
        </p>
        <footer className="kpi__foot">
          <Delta value={merchDelta} />
        </footer>
      </article>
    </section>
  )
}
