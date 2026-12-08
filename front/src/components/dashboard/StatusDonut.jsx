import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Doughnut } from 'react-chartjs-2'
import { baseOptions, lighten, palette, tooltipStyle } from './chartSetup.js'
import { count, percent } from '../../utils/dashboardFormat.js'
import { getStatusInfo, statusSortIndex } from '../../utils/statusMap.js'

// Cada fatia usa a cor do tom em statusMap.js; status do mesmo tom ganham tons progressivamente mais claros.
function buildSlices(items) {
  const p = palette()
  const seen = {}
  return [...items]
    .sort((a, b) => statusSortIndex(a.status) - statusSortIndex(b.status) || b.count - a.count)
    .map((item) => {
      const info = getStatusInfo(item.status)
      const n = seen[info.tone] ?? 0
      seen[info.tone] = n + 1
      return { ...item, label: info.label, color: lighten(p.tone[info.tone] || p.tone.gray, Math.min(0.55, n * 0.28)) }
    })
}

export default function StatusDonut({ statuses, total }) {
  const navigate = useNavigate()
  const slices = useMemo(() => buildSlices(statuses || []), [statuses])

  const { data, options } = useMemo(() => {
    const base = baseOptions()
    return {
      data: {
        labels: slices.map((s) => s.label),
        datasets: [
          {
            data: slices.map((s) => s.count),
            backgroundColor: slices.map((s) => s.color),
            borderColor: '#ffffff',
            borderWidth: 3,
            hoverOffset: 6,
            borderRadius: 4,
            spacing: 0,
          },
        ],
      },
      options: {
        ...base,
        cutout: '72%',
        layout: { padding: 6 },
        plugins: {
          legend: { display: false },
          tooltip: {
            ...tooltipStyle(),
            callbacks: {
              label: (ctx) => ` ${count(ctx.parsed)} (${percent((ctx.parsed / (total || 1)) * 100)})`,
            },
          },
        },
        onClick: (_evt, elements) => {
          if (!elements.length) return
          navigate(`/entregas?status=${encodeURIComponent(slices[elements[0].index].status)}`)
        },
        onHover: (evt, elements) => {
          const el = evt.native?.target
          if (el) el.style.cursor = elements.length ? 'pointer' : 'default'
        },
      },
    }
  }, [slices, total, navigate])

  return (
    <div className="donut">
      <div className="donut__chart">
        <Doughnut data={data} options={options} aria-label="Distribuição das entregas por status" role="img" />
        <div className="donut__center" aria-hidden="true">
          <span className="donut__total">{count(total)}</span>
          <span className="donut__caption">entregas</span>
        </div>
      </div>
      <ul className="donut__legend">
        {slices.map((s) => (
          <li key={s.status}>
            <Link to={`/entregas?status=${encodeURIComponent(s.status)}`} className="donut__row" title={`Ver entregas: ${s.label}`}>
              <i className="donut__dot" style={{ background: s.color }} />
              <span className="donut__name">{s.label}</span>
              <span className="donut__count">{count(s.count)}</span>
              <span className="donut__pct">{percent(total ? (s.count / total) * 100 : 0, 0)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
