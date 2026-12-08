import { useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import brazil from '@svg-maps/brazil' // mapa SVG vetorial (CC BY 4.0): sem chave de API, funciona offline
import { count, percent, UF_NAMES } from '../../utils/dashboardFormat.js'

export const METRICS = [
  { id: 'total', label: 'Volume', hint: 'entregas por UF de destino' },
  { id: 'rate', label: 'Entregues', hint: '% de entregas concluídas' },
  { id: 'critical', label: 'Críticas', hint: 'atrasadas, com ocorrência ou devolvidas' },
]

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
function ramp(stops, t) {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(x))
  const f = x - i
  const a = hex(stops[i])
  const b = hex(stops[i + 1])
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(',')})`
}
const RAMPS = {
  total: ['#1f4163', '#1b7a82', '#34d3a0'],
  rate: ['#3a4a63', '#1b8a7a', '#34d3a0'],
  critical: ['#4a3a4e', '#c9762e', '#ff6b5e'],
}

export function metricValue(bucket, metric) {
  if (!bucket) return null
  if (metric === 'rate') return bucket.total ? (bucket.delivered / bucket.total) * 100 : 0
  return bucket[metric]
}

export default function BrazilMap({ ufs, metric, selected, onSelect }) {
  const wrap = useRef(null)
  const [tip, setTip] = useState(null)

  const max = useMemo(() => {
    if (metric === 'rate') return 100
    return Math.max(1, ...[...ufs.values()].map((b) => b[metric] || 0))
  }, [ufs, metric])

  const fillFor = (uf) => {
    const bucket = ufs.get(uf)
    if (!bucket) return null
    const v = metricValue(bucket, metric)
    // raiz suaviza a escala para que UFs pequenas não sumam ao lado de SP
    const t = metric === 'rate' ? v / 100 : Math.sqrt(v / max)
    return ramp(RAMPS[metric], 0.12 + t * 0.88)
  }

  const move = (e, uf) => {
    const box = wrap.current?.getBoundingClientRect()
    if (!box) return
    setTip({ uf, x: e.clientX - box.left, y: e.clientY - box.top })
  }

  // a UF selecionada é desenhada por último para o contorno ficar por cima dos vizinhos
  const locations = useMemo(
    () => [...brazil.locations].sort((a, b) => (a.id.toUpperCase() === selected) - (b.id.toUpperCase() === selected)),
    [selected],
  )

  const tipBucket = tip ? ufs.get(tip.uf) : null
  const legend = RAMPS[metric]

  return (
    <div className="map" ref={wrap}>
      <svg
        className="map__svg"
        viewBox={brazil.viewBox}
        role="group"
        aria-label="Mapa do Brasil por estado de destino"
        onMouseLeave={() => setTip(null)}
      >
        {locations.map((loc) => {
          const uf = loc.id.toUpperCase()
          const fill = fillFor(uf)
          const has = Boolean(ufs.get(uf))
          const isSel = selected === uf
          return (
            <path
              key={uf}
              d={loc.path}
              className={`map__uf ${has ? 'map__uf--data' : ''} ${isSel ? 'is-selected' : ''}`}
              style={{ fill: fill || undefined }}
              tabIndex={has ? 0 : -1}
              role={has ? 'button' : undefined}
              aria-pressed={has ? isSel : undefined}
              aria-label={has ? `${UF_NAMES[uf]}: ${count(ufs.get(uf).total)} entregas` : `${UF_NAMES[uf]}: sem entregas`}
              onMouseEnter={(e) => move(e, uf)}
              onMouseMove={(e) => move(e, uf)}
              onFocus={() => setTip(null)}
              onClick={() => has && onSelect(isSel ? null : uf)}
              onKeyDown={(e) => {
                if (has && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault()
                  onSelect(isSel ? null : uf)
                }
              }}
            />
          )
        })}
      </svg>

      <div className="map__legend" aria-hidden="true">
        <span>{metric === 'rate' ? '0%' : 'Menos'}</span>
        <i style={{ background: `linear-gradient(90deg, ${legend.join(',')})` }} />
        <span>{metric === 'rate' ? '100%' : 'Mais'}</span>
      </div>

      {tip && (
        <div className="map__tip" style={{ left: tip.x, top: tip.y }} role="status">
          <strong>
            {UF_NAMES[tip.uf]} <span>· {tip.uf}</span>
          </strong>
          {tipBucket ? (
            <dl>
              <div><dt>Pedidos</dt><dd>{count(tipBucket.total)}</dd></div>
              <div><dt>Entregues</dt><dd>{percent(metricValue(tipBucket, 'rate'))}</dd></div>
              <div><dt>Críticas</dt><dd>{count(tipBucket.critical)}</dd></div>
            </dl>
          ) : (
            <p>Sem entregas</p>
          )}
        </div>
      )}
    </div>
  )
}

// Painel lateral: ranking de UFs ou detalhe da UF selecionada.
export function MapSidePanel({ ufs, metric, selected, onSelect, cities }) {
  const bucket = selected ? ufs.get(selected) : null

  if (selected && bucket) {
    const rate = metricValue(bucket, 'rate')
    return (
      <div className="mapside">
        <div className="mapside__head">
          <div>
            <p className="mapside__eyebrow">Estado selecionado</p>
            <h3 className="mapside__title">{UF_NAMES[selected]}</h3>
          </div>
          <button type="button" className="mapside__clear" onClick={() => onSelect(null)} aria-label="Limpar seleção">
            <X size={14} aria-hidden="true" />
          </button>
        </div>
        <dl className="mapside__stats">
          <div><dt>Pedidos</dt><dd>{count(bucket.total)}</dd></div>
          <div><dt>Entregues</dt><dd>{percent(rate)}</dd></div>
          <div><dt>Em andamento</dt><dd>{count(bucket.inProgress)}</dd></div>
          <div className={bucket.critical ? 'is-alert' : ''}><dt>Críticas</dt><dd>{count(bucket.critical)}</dd></div>
        </dl>
        <p className="mapside__sub">Principais cidades</p>
        <ol className="mapside__list">
          {cities.length === 0 && <li className="mapside__empty">Sem cidades informadas.</li>}
          {cities.map((c) => (
            <li key={c.key}>
              <span className="mapside__name">{c.city}</span>
              <span className="mapside__val">{count(c.total)}</span>
            </li>
          ))}
        </ol>
      </div>
    )
  }

  const ranking = [...ufs.values()]
    .sort((a, b) => (metricValue(b, metric) ?? 0) - (metricValue(a, metric) ?? 0) || b.total - a.total)
    .slice(0, 6)
  const top = Math.max(1, ...ranking.map((b) => metricValue(b, metric) ?? 0))
  const info = METRICS.find((m) => m.id === metric)

  return (
    <div className="mapside">
      <p className="mapside__eyebrow">Ranking por UF</p>
      <h3 className="mapside__title">{info.label}</h3>
      <p className="mapside__hint">{info.hint}. Clique no mapa para detalhar.</p>
      <ol className="mapside__list mapside__list--rank">
        {ranking.length === 0 && <li className="mapside__empty">Sem dados geográficos.</li>}
        {ranking.map((b, i) => {
          const v = metricValue(b, metric) ?? 0
          return (
            <li key={b.key}>
              <button type="button" onClick={() => onSelect(b.key)}>
                <span className="mapside__rank">{i + 1}</span>
                <span className="mapside__name">{b.key}</span>
                <span className="mapside__bar"><i style={{ width: `${(v / top) * 100}%` }} /></span>
                <span className="mapside__val">{metric === 'rate' ? percent(v, 0) : count(v)}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
