import { getStatusInfo } from '../utils/statusMap.js'

export default function StatusBadge({ status }) {
  const info = getStatusInfo(status)
  return (
    <span className={`badge badge--${info.tone}`} title={`Status no portal: ${info.raw ?? '—'}`}>
      <span className="badge__dot" aria-hidden="true" />
      {info.label}
    </span>
  )
}
