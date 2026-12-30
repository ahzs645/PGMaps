/** The model's lines over the photo, each part by how it lies there: whole on an edge, dashed beside one, dotted off. */
import type { Lies } from '@/lib/photoMatching/lineFit'
import type { Fitted } from './lineLook'

const COLOURS: Record<Lies, string> = { on: '#00d08a', near: '#fbbf24', off: '#ef4444' }
const ORDER: readonly Lies[] = ['off', 'near', 'on']

export function LineFitMarks({ fitted: { paths, width, height } }: { fitted: Fitted }) {
  return (
    <svg
      aria-hidden
      data-testid="line-fit"
      viewBox={`0 0 ${width} ${height}`}
      className="absolute inset-0 size-full"
      fill="none"
      strokeLinecap="round"
    >
      {ORDER.map((lies) => (
        <g key={lies}>
          <path d={paths[lies]} stroke="#111827" strokeOpacity={0.5} strokeWidth={3} />
          <path d={paths[lies]} stroke={COLOURS[lies]} strokeWidth={1.7} />
        </g>
      ))}
    </svg>
  )
}
