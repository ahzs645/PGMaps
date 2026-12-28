import { BADGE_PATHS, NO_GO } from './badgePaths'
import type { Rating } from './skiHill'
import { ratingColor, ratingLabel } from './skiHill'

export function RatingBadge({
  rating,
  className = 'size-4',
  spoken = false,
  closed = false,
}: {
  rating: Rating | null
  className?: string
  /** Read the rating out, where no text beside the badge says it. */
  spoken?: boolean
  /** Put the no-go ring round it. */
  closed?: boolean
}) {
  const signs = BADGE_PATHS[rating ?? 'none'].map((d) => (
    <path key={d} d={d} fill={ratingColor(rating)} stroke="#fff" strokeWidth="0.9" />
  ))
  const { radius, width, bar, scale, color } = NO_GO
  return (
    // Black signs need an edge on a dark sidebar, as the metal ones have.
    <svg
      viewBox={closed ? '-1.5 -1.5 19 19' : '-1 -1 18 18'}
      className={className}
      {...(spoken
        ? { role: 'img', 'aria-label': `${ratingLabel(rating)}${closed ? ', closed' : ''}` }
        : { 'aria-hidden': true })}
    >
      {closed ? (
        <>
          <circle cx="8" cy="8" r={radius} fill="#fff" />
          <g transform={`translate(8 8) scale(${scale}) translate(-8 -8)`}>{signs}</g>
          <g fill="none" stroke={color} strokeWidth={width}>
            <circle cx="8" cy="8" r={radius} />
            <path d={`M${8 - bar} ${8 - bar}L${8 + bar} ${8 + bar}`} />
          </g>
        </>
      ) : (
        signs
      )}
    </svg>
  )
}
