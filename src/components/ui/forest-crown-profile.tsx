import { linePath } from '@/lib/chartMarks'
import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import * as plots from '@/lib/plotExport'
import { reachAt } from '@/lib/forestry/crownProfile'
import type { Crown } from '@/lib/forestry/forestScene'

/** Compare a north-up survey profile against the disk fitted at the same peak. */
export function ForestCrownProfile({
  tree,
  circularWidth,
  draft = false,
}: {
  tree: Crown
  circularWidth: number
  draft?: boolean
}) {
  const [, , , height, width, profile] = tree
  if (!profile) return null
  const radius = width / 2
  const radii = Array.from(profile.reach, (r) => r * radius)
  const min = Math.min(...radii),
    max = Math.max(...radii)
  const scale = 30 / Math.max(max, circularWidth / 2)
  const outline = Array.from({ length: 64 }, (_, i) => {
    const a = (i * Math.PI) / 32
    const r = scale * radius * reachAt(profile.reach, i / 8)
    return { x: r * Math.cos(a), y: -r * Math.sin(a) }
  })
  return (
    <div className="mt-1 flex items-center justify-center gap-2 border-t pt-1 text-left">
      <svg
        className="size-16 shrink-0 text-teal-700 dark:text-teal-400"
        viewBox="-33 -33 66 66"
        role="img"
        aria-label="Asymmetric crown and dashed circular fit, north up"
      >
        <path
          d={`${linePath(outline) ?? ''}Z`}
          fill="currentColor"
          fillOpacity=".22"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <circle
          className="text-foreground"
          r={(circularWidth / 2) * scale}
          fill="none"
          stroke="currentColor"
          strokeDasharray="3 2"
        />
        <circle r="2" fill="currentColor" />
      </svg>
      <AnalysisFigureButton
        build={() =>
          plots.lines('Crown reach', 'Bearing (degrees clockwise from north)', 'm', [
            { name: 'Surveyed radius', points: [...radii, radii[0]].map((v, i) => [(360 * i) / radii.length, v]) },
            {
              name: 'Fitted radius',
              points: [
                [0, circularWidth / 2],
                [360, circularWidth / 2],
              ],
            },
          ])
        }
      />

      <div>
        <p className="font-medium">Peak height {height.toFixed(1)} m</p>
        <p>
          Reach {min.toFixed(1)}–{max.toFixed(1)} m
        </p>
        <p className="text-muted-foreground">{draft ? 'Outline preview' : profile.samples + ' assigned returns'}</p>
      </div>
    </div>
  )
}
