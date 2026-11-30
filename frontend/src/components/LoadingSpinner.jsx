import './LoadingStates.css'

export default function LoadingSpinner({
  size = 'md',
  label = 'Loading',
  className = '',
}) {
  return (
    <span
      className={`rp-spinner rp-spinner-${size} ${className}`.trim()}
      role="status"
      aria-label={label}
    >
      <span className="rp-spinner-circle" aria-hidden="true" />
      <span className="rp-spinner-label">{label}</span>
    </span>
  )
}
