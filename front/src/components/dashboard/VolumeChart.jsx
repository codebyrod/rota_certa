import { useMemo } from 'react'
import { Bar } from 'react-chartjs-2'
import { baseOptions, palette, tooltipStyle } from './chartSetup.js'
import { count, shortDay, weekdayLabel } from '../../utils/dashboardFormat.js'

// Entregas previstas (estimated_delivery_date) × concluídas (delivered_at), últimos 14 dias.
export default function VolumeChart({ series }) {
  const totals = useMemo(
    () => series.reduce((a, d) => ({ expected: a.expected + d.expected, delivered: a.delivered + d.delivered }), { expected: 0, delivered: 0 }),
    [series],
  )

  const { data, options } = useMemo(() => {
    const p = palette()
    const base = baseOptions()
    const todayIndex = series.length - 1
    return {
      data: {
        labels: series.map((d) => shortDay(d.date)),
        datasets: [
          {
            label: 'Previstas',
            data: series.map((d) => d.expected),
            backgroundColor: series.map((_, i) => (i === todayIndex ? p.navy600 : `${p.navy600}38`)),
            hoverBackgroundColor: p.navy600,
            borderRadius: 6,
            borderSkipped: false,
            barPercentage: 0.82,
            categoryPercentage: 0.78,
          },
          {
            label: 'Entregues',
            data: series.map((d) => d.delivered),
            backgroundColor: series.map((_, i) => (i === todayIndex ? p.green300 : p.green500)),
            hoverBackgroundColor: p.green300,
            borderRadius: 6,
            borderSkipped: false,
            barPercentage: 0.82,
            categoryPercentage: 0.78,
          },
        ],
      },
      options: {
        ...base,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            ...tooltipStyle(),
            callbacks: {
              title: (items) => {
                const d = series[items[0].dataIndex]
                return `${weekdayLabel(d.date)}, ${shortDay(d.date)}${items[0].dataIndex === todayIndex ? ' (hoje)' : ''}`
              },
              label: (ctx) => ` ${ctx.dataset.label}: ${count(ctx.parsed.y)}`,
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { color: p.ink300, font: { size: 11 }, maxRotation: 0 },
          },
          y: {
            beginAtZero: true,
            border: { display: false },
            grid: { color: p.line, tickBorderDash: [3, 3] },
            ticks: { color: p.ink300, font: { size: 11 }, precision: 0, maxTicksLimit: 5 },
          },
        },
      },
    }
  }, [series])

  return (
    <div className="chart-block">
      <div className="chart-legend">
        <span className="chart-legend__item">
          <i style={{ background: 'var(--navy-600)', opacity: 0.45 }} /> Previstas <strong>{count(totals.expected)}</strong>
        </span>
        <span className="chart-legend__item">
          <i style={{ background: 'var(--green-500)' }} /> Entregues <strong>{count(totals.delivered)}</strong>
        </span>
      </div>
      <div className="chart-canvas chart-canvas--volume">
        <Bar data={data} options={options} aria-label="Entregas previstas versus entregues por dia" role="img" />
      </div>
    </div>
  )
}
