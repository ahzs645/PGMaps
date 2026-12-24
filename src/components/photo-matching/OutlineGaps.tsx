/**
 * The photo's own outline, coloured by how far the scene's line is from it (`outlineGaps.ts`). Line style says the same
 * as colour: solid agrees, dashed is close, dotted is off.
 */
import { gapText, type GapGrade, type OutlineGaps as Gaps } from '@/lib/photoMatching/outlineGaps'
import { cn } from '@/lib/utils'

const STYLE: Record<GapGrade, { stroke: string; dash?: string; word: string; sample: string }> = {
  agrees: { stroke: 'stroke-success', word: 'Agrees', sample: '━' },
  close: { stroke: 'stroke-warning', dash: '10 5', word: 'Close', sample: '╍' },
  off: { stroke: 'stroke-danger', dash: '2 5', word: 'Off', sample: '┅' },
}
const TEXT: Record<GapGrade, string> = { agrees: 'text-success', close: 'text-warning', off: 'text-danger' }

export function OutlineGapsLayer({
  gaps,
  size,
  scale = 1,
}: {
  gaps: Gaps
  /** The frame the gaps were read in. */
  size: { width: number; height: number }
  /** The photo's pixels in one of the frame's, for the words. */
  scale?: number
}) {
  return (
    <svg
      className="absolute inset-0 size-full"
      viewBox={`0 0 ${size.width} ${size.height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="How far the outline is off"
    >
      {gaps.stretches.map((stretch, i) => {
        const points = stretch.points.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
        const { stroke, dash, word } = STYLE[stretch.grade]
        const line = { points, fill: 'none', vectorEffect: 'non-scaling-stroke', strokeLinecap: 'round' } as const
        return (
          <g key={i}>
            <polyline {...line} className="stroke-black/60" strokeWidth={5} />
            <polyline {...line} className={stroke} strokeWidth={2.5} strokeDasharray={dash} />
            <polyline {...line} style={{ pointerEvents: 'stroke' }} stroke="transparent" strokeWidth={14}>
              <title>
                {word}: {gapText(stretch, scale)}
              </title>
            </polyline>
          </g>
        )
      })}
    </svg>
  )
}

/** The names of the three line styles. */
export function OutlineGapsKey() {
  return (
    <span className="flex flex-wrap gap-x-3">
      {(Object.keys(STYLE) as GapGrade[]).map((grade) => (
        <span key={grade}>
          <span className={cn('font-bold', TEXT[grade])} aria-hidden>
            {STYLE[grade].sample}
          </span>{' '}
          {STYLE[grade].word}
        </span>
      ))}
    </span>
  )
}
