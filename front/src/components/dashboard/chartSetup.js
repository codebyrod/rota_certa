// Registro único do Chart.js (somente o que o dashboard usa) + tema alinhado aos tokens de index.css.
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Tooltip,
} from 'chart.js'

ChartJS.register(ArcElement, BarElement, CategoryScale, LinearScale, Tooltip, Legend)

const reduceMotion =
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// Lê um token CSS (:root) e cai no valor padrão se ainda não estiver disponível.
export function token(name, fallback) {
  if (typeof document === 'undefined') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

export const palette = () => ({
  navy900: token('--navy-900', '#0b192c'),
  navy700: token('--navy-700', '#1a3452'),
  navy600: token('--navy-600', '#29486b'),
  green500: token('--green-500', '#12a072'),
  green300: token('--green-300', '#34d3a0'),
  ink500: token('--ink-500', '#566578'),
  ink300: token('--ink-300', '#8795a6'),
  line: token('--line', '#e0e6ec'),
  tone: {
    green: token('--tone-green-dot', '#12a072'),
    blue: token('--tone-blue-dot', '#2f74d0'),
    gray: token('--tone-gray-dot', '#8795a6'),
    amber: token('--tone-amber-dot', '#e0a100'),
    orange: token('--tone-orange-dot', '#ee7a1c'),
    red: token('--tone-red-dot', '#d93b3b'),
  },
})

// Mistura `hex` com branco (amount 0–1) para diferenciar fatias do mesmo tom.
export function lighten(hex, amount) {
  const n = parseInt(hex.replace('#', ''), 16)
  const mix = (c) => Math.round(c + (255 - c) * amount)
  const r = mix((n >> 16) & 255)
  const g = mix((n >> 8) & 255)
  const b = mix(n & 255)
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`
}

export function baseOptions() {
  const p = palette()
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: reduceMotion ? false : { duration: 450 },
    font: { family: token('--font-sans', 'system-ui') },
    color: p.ink500,
  }
}

// Tooltip escuro padrão (azul-marinho da marca, números em fonte mono).
export function tooltipStyle() {
  const p = palette()
  return {
    backgroundColor: p.navy900,
    titleColor: '#ffffff',
    bodyColor: '#dbe4ee',
    borderColor: p.navy600,
    borderWidth: 1,
    padding: 10,
    cornerRadius: 8,
    boxPadding: 4,
    usePointStyle: true,
    titleFont: { family: token('--font-sans', 'system-ui'), weight: '700', size: 12 },
    bodyFont: { family: token('--font-mono', 'monospace'), size: 12 },
  }
}
