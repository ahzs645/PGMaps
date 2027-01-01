/** What the camera is out by: from each thing in the photo a line to where this camera puts it. */
import type { PointError } from './pairs'
import { dashOf, pointColours, stateOfPoint } from './pointColours'

/** More lines than these hide the photo. */
const MOST = 160
const px = (size: number) => `calc(${size}px / var(--zoom-pan-scale, 1))`
const share = (at: number) => `${at * 100}%`

export function PointErrors({ errors }: { errors: readonly PointError[] }) {
  const step = Math.max(1, errors.length / MOST)
  const drawn = errors.filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step))
  return (
    <svg aria-hidden data-testid="point-errors" className="absolute inset-0 size-full overflow-visible">
      {drawn.map(({ x, y, toX, toY, off }, i) => {
        const state = stateOfPoint(off)
        const line = { x1: share(x), y1: share(y), x2: share(toX), y2: share(toY) }
        return (
          <g key={i} fill="none" stroke={pointColours[state]}>
            <line {...line} stroke="white" strokeOpacity={0.8} style={{ strokeWidth: px(4) }} />
            <line {...line} strokeDasharray={dashOf(state)} style={{ strokeWidth: px(2) }} />
            <circle cx={share(x)} cy={share(y)} fill="white" style={{ r: px(3), strokeWidth: px(1.5) }} />
          </g>
        )
      })}
    </svg>
  )
}
