import './LoadingStates.css'

export function Skeleton({
  width = '100%',
  height = '1rem',
  radius = '0.5rem',
  className = '',
}) {
  return (
    <span
      className={`rp-skeleton ${className}`.trim()}
      aria-hidden="true"
      style={{ width, height, borderRadius: radius }}
    />
  )
}

export function SkeletonText({ lines = 3, lastLineWidth = '65%' }) {
  return (
    <span className="rp-skeleton-text" aria-label="Loading content" role="status">
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton
          key={index}
          width={index === lines - 1 ? lastLineWidth : '100%'}
          height="0.8rem"
        />
      ))}
    </span>
  )
}

export function SkeletonCard() {
  return (
    <span className="rp-skeleton-card" aria-label="Loading card" role="status">
      <Skeleton width="42%" height="0.8rem" />
      <Skeleton width="68%" height="1.8rem" />
      <Skeleton width="90%" height="0.7rem" />
    </span>
  )
}
