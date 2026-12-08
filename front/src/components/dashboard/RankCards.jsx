import { ArrowRight } from 'lucide-react'
import { Bar } from 'react-chartjs-2'
import { useMemo } from 'react'
import { baseOptions, palette, tooltipStyle } from './chartSetup.js'
import { count, percent, UF_NAMES } from '../../utils/dashboardFormat.js'

// Principais corredores logísticos (UF de origem → UF de destino).
export function Corridors({ rows, total, uf }) {
  const max = Math.max(1, ...rows.map((r) => r.total))
  return (
    <ol className="rank">
      {rows.length === 0 && <li className="rank__empty">{uf ? `Nenhum corredor com destino a ${uf}.` : 'Sem origem e destino informados.'}</li>}
      {rows.map((r, i) => (
        <li key={r.key} className="rank__row">
          <span className="rank__pos">{i + 1}</span>
          <span className="rank__route" title={`${UF_NAMES[r.origin] || r.origin} → ${UF_NAMES[r.destination] || r.destination}`}>
            {r.origin}
            <ArrowRight size={13} aria-hidden="true" />
            {r.destination}
          </span>
          <span className="rank__bar" aria-hidden="true">
            <i style={{ width: `${(r.total / max) * 100}%` }} />
          </span>
          <span className="rank__val">{count(r.total)}</span>
          <span className="rank__share">{percent(total ? (r.total / total) * 100 : 0, 0)}</span>
        </li>
      ))}
    </ol>
  )
}

// Cidades de destino com mais entregas.
export function Cities({ rows, uf }) {
  const max = Math.max(1, ...rows.map((r) => r.total))
  return (
    <ol className="rank">
      {rows.length === 0 && <li className="rank__empty">Sem cidades informadas.</li>}
      {rows.map((r, i) => (
        <li key={r.key} className="rank__row">
          <span className="rank__pos">{i + 1}</span>
          <span className="rank__city">
            {r.city}
            {!uf && <small>{r.uf}</small>}
          </span>
          <span className="rank__bar" aria-hidden="true">
            <i style={{ width: `${(r.total / max) * 100}%` }} />
          </span>
          <span className="rank__val">{count(r.total)}</span>
          <span className="rank__share" title="Entregues">{percent(r.total ? (r.delivered / r.total) * 100 : 0, 0)}</span>
        </li>
      ))}
    </ol>
  )
}

// Barras horizontais empilhadas: situação das entregas nas UFs de maior volume.
export function UfStackedChart({ ufs, selected }) {
  const rows = useMemo(() => [...ufs.values()].sort((a, b) => b.total - a.total).slice(0, 8), [ufs])

  const { data, options } = useMemo(() => {
    const p = palette()
    const base = baseOptions()
    const seg = (label, key, color) => ({
      label,
      data: rows.map((r) => r[key]),
      backgroundColor: rows.map((r) => (selected && r.key !== selected ? `${color}55` : color)),
      borderRadius: 4,
      borderSkipped: false,
      barThickness: 14,
    })
    return {
      data: {
        labels: rows.map((r) => r.key),
        datasets: [
          seg('Entregues', 'delivered', p.green500),
          seg('Em andamento', 'inProgress', p.tone.blue),
          seg('Críticas', 'critical', p.tone.red),
          seg('Canceladas', 'cancelled', p.tone.gray),
        ],
      },
      options: {
        ...base,
        indexAxis: 'y',
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'bottom',
            labels: { usePointStyle: true, pointStyle: 'rectRounded', boxWidth: 8, boxHeight: 8, padding: 14, color: p.ink500, font: { size: 11.5 } },
          },
          tooltip: {
            ...tooltipStyle(),
            callbacks: {
              title: (items) => UF_NAMES[items[0].label] || items[0].label,
              label: (ctx) => ` ${ctx.dataset.label}: ${count(ctx.parsed.x)}`,
            },
          },
        },
        scales: {
          x: {
            stacked: true,
            border: { display: false },
            grid: { color: p.line, tickBorderDash: [3, 3] },
            ticks: { color: p.ink300, font: { size: 11 }, precision: 0, maxTicksLimit: 5 },
          },
          y: {
            stacked: true,
            grid: { display: false },
            border: { display: false },
            ticks: { color: p.ink500, font: { family: "'JetBrains Mono Variable', monospace", size: 11.5, weight: '600' } },
          },
        },
      },
    }
  }, [rows, selected])

  if (rows.length === 0) return <p className="rank__empty">Sem dados geográficos.</p>
  return (
    <div className="chart-canvas chart-canvas--uf" style={{ minHeight: 56 + rows.length * 30 }}>
      <Bar data={data} options={options} aria-label="Situação das entregas por UF de destino" role="img" />
    </div>
  )
}
