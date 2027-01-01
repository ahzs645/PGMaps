import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { LiveLine } from '@/lib/chartMarks'
import { ChartAxisTitles } from '@/components/ui/chart-axis-titles'
import type { XY } from './grid'

/** Plot the same measurements exported in the schedules. Nulls break the ground line. */
export function SectionChart({
  points,
  cuts = [],
  xNote,
  scatter = false,
  xTitle,
  yTitle,
}: {
  points: (XY | readonly [number, null])[]
  cuts?: number[]
  xNote?: string
  scatter?: boolean
  xTitle: string
  yTitle: string
}) {
  const pairs = points.filter((p): p is XY => p[1] !== null)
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
  // Keep one mark for each occupied plot pixel in dense stands.
  const dots = scatter
    ? Array.from(new Set(pairs.map(([x, y]) => Math.round(px(x)) + ',' + Math.round(py(y)))))
        .map((p) => 'M' + p + 'h.1')
        .join(' ')
    : ''
  return (
    <>
      <FigureMenu
        label="Section figure"
        build={() => {
          const title = yTitle + ' by ' + xTitle
          if (scatter)
            return plots.scatter(title, xTitle, yTitle, [
              { name: yTitle, color: '#0d9488', points: pairs.map(([x, y]) => ({ x, y })) },
            ])
          return plots.lines(
            title,
            xTitle,
            yTitle,
            [{ name: yTitle, color: '#0d9488', points }],
            undefined,
            cuts.length ? 'Paid log ends are marked on the original stem diagram.' : undefined,
          )
        }}
      >
        <ChartAxisTitles y={yTitle} x={xNote ? xTitle + ' · ' + xNote : xTitle}>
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
            {scatter ? (
              <path d={dots} fill="none" stroke="#0d9488" strokeWidth={3} strokeLinecap="round" />
            ) : (
              <LiveLine
                points={points.map((p) => ({ x: px(p[0]), y: p[1] === null ? null : py(p[1]) }))}
                stroke="#0d9488"
                strokeWidth={2}
              />
            )}
            {cuts.map((k) => (
              <path key={k} d={'M' + px(k) + ' 13v124'} stroke="#ea580c" strokeDasharray="4 2" />
            ))}
          </svg>
        </ChartAxisTitles>
      </FigureMenu>
    </>
  )
}
