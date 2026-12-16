import type { Rating } from './skiHill'
import { ratingColor, ratingLabel } from './skiHill'

/** The Canadian trail signs on a 16-unit square, as SVG path data; the map's badges draw the same ones. */
export const BADGE_PATHS: Record<Rating | 'none', string[]> = {
  easy: ['M8 2a6 6 0 1 0 0 12a6 6 0 1 0 0-12z'],
  intermediate: ['M2.75 2.75h10.5v10.5H2.75z'],
  advanced: ['M8 1.2L14.8 8L8 14.8L1.2 8z'],
  expert: ['M4.6 3.4L9.2 8L4.6 12.6L0 8z', 'M11.4 3.4L16 8L11.4 12.6L6.8 8z'],
  none: ['M8 4.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z'],
}

/** A closed run's sign: its own, smaller, in a red ring with a bar across. On the badge's 16 units. */
export const NO_GO = { radius: 8.2, width: 1.9, bar: 5.8, scale: 0.62, color: '#d81e28' }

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
