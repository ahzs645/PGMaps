import { ChartAxisTitles } from '@/components/ui/chart-axis-titles'
import type { XY } from './grid'

/** Plot the same measurements exported in the schedules. Nulls break the ground line. */
export function SectionChart({
  points,
  cuts = [],
  scatter = false,
  xTitle,
  yTitle,
}: {
  points: (XY | null)[]
  cuts?: number[]
  scatter?: boolean
  xTitle: string
  yTitle: string
}) {
  const pairs = points.filter((p) => p !== null)
  if (!pairs.length) return null
  let xmax = 0,
    ymin = Infinity,
    ymax = -Infinity
  for (const [x, y] of pairs) {
    xmax = Math.max(xmax, x)
    ymin = Math.min(ymin, y)
    ymax = Math.max(ymax, y)
  }
  if (scatter || cuts.length) ymin = 0
  if (ymax === ymin) ymax += 1
  const px = (x: number) => 44 + (250 * x) / Math.max(xmax, 1)
  const py = (y: number) => 137 - (124 * (y - ymin)) / (ymax - ymin)
  const path = points
    .map((p, i) => (p ? (points[i - 1] ? 'L' : 'M') + px(p[0]).toFixed(2) + ' ' + py(p[1]).toFixed(2) : ''))
    .join(' ')
  // Keep one mark for each occupied plot pixel in dense stands.
  const dots = scatter
    ? Array.from(new Set(pairs.map(([x, y]) => Math.round(px(x)) + ',' + Math.round(py(y)))))
        .map((p) => 'M' + p + 'h.1')
        .join(' ')
    : ''
  return (
    <ChartAxisTitles y={yTitle} x={xTitle}>
      <svg
        viewBox="0 0 314 158"
        role="img"
        aria-label={yTitle + ' by ' + xTitle}
        className="w-full text-[10px] text-muted-foreground"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((k) => (
          <g key={k} fill="currentColor">
            <path d={'M44 ' + (137 - 124 * k) + 'h250'} stroke="currentColor" opacity=".25" />
            <text x="39" y={140 - 124 * k} textAnchor="end">
              {(ymin + k * (ymax - ymin)).toFixed(1)}
            </text>
            <text x={44 + k * 250} y={152} textAnchor="middle">
              {(k * xmax).toFixed(1)}
            </text>
          </g>
        ))}
        <path
          d={scatter ? dots : path}
          fill="none"
          stroke="#0d9488"
          strokeWidth={scatter ? 3 : 2}
          strokeLinecap="round"
        />
        {cuts.map((k) => (
          <path key={k} d={'M' + px(k) + ' 13v124'} stroke="#ea580c" strokeDasharray="4 2" />
        ))}
      </svg>
    </ChartAxisTitles>
  )
}
