import { LiveLine, Point } from '@/lib/chartMarks'
import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { wireElevation } from '@pgmaps/geo-toolkit/calculations/power-lines'
import { SidebarSection } from '@/components/ui/map-panels'
import { study } from './transmission'

export function GapProfile({ index, visible, toggle }: { index: number; visible: boolean; toggle: () => void }) {
  const span = study.spans[index]
  if (!span) return null
  const points = span.gaps.filter((g) => g !== null)
  const minimum = Math.min(...points.map((p) => p.gap))
  const high = Math.max(...span.bands.flatMap((w) => [w.start, w.end])) + 2
  const low = Math.min(...span.ground.filter((z) => z !== null)) - 1
  const x = (t: number) => 5 + 270 * t
  const y = (z: number) => 98 - (92 * (z - low)) / (high - low)
  const wire = span.bands[1]
  return (
    <SidebarSection title="Vegetation · July 2024">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={visible} onChange={toggle} />
        Show gaps on map
      </label>
      <FigureMenu
        build={() =>
          plots.lines('Vegetation gaps', 'Position along span (%)', 'm', [
            {
              name: 'Clearance',
              points: span.gaps.map((p, i) => [100 * (p?.t ?? (i + 0.5) / span.gaps.length), p?.gap]),
            },
          ])
        }
      >
        <svg
          viewBox="0 0 280 105"
          className="my-2 w-full"
          role="img"
          aria-label="Vertical profile of fitted wires, possible vegetation and ground"
        >
          {span.ground.map((z, i) =>
            z == null ? null : <path key={i} d={`M${x(i / 48)} ${y(z)} V103`} stroke="#7c7360" strokeWidth={5.8} />,
          )}
          <LiveLine
            points={span.ground.map((_, i) => ({
              x: x(i / 48),
              y: y(wireElevation(wire.start, wire.end, wire.sag, i / 48)),
            }))}
            stroke="#fff2c4"
            strokeWidth={1.6}
          />
          {points.map((p) => (
            <g key={p.t} stroke={p.gap === minimum ? '#ffbf54' : '#71dfc5'}>
              <path
                d={`M${x(p.t)} ${y(p.z + p.gap)}V${y(p.z)}`}
                opacity={p.gap === minimum ? 1 : 0.46}
                strokeWidth={p.gap === minimum ? 2 : 1}
              />
              <Point cx={x(p.t)} cy={y(p.z)} r={p.gap === minimum ? 2.7 : 1.2} />
            </g>
          ))}
        </svg>
      </FigureMenu>

      <div className="flex justify-between text-xs">
        <span className="text-[#ffc566]">
          {points.length ? `Min. vertical gap ${minimum.toFixed(1)} m` : 'No returns'}
        </span>
        <span>{points.length} / 48 bins</span>
      </div>
      <p className="cw-caveat">
        Green marks show possible vegetation below a wire. Gold marks the smallest sampled gap. Blank bins lack
        observations. The vertical scale is exaggerated.
      </p>
      <p className="cw-caveat">The scan has no tree labels. Use these estimates for visual review only.</p>
    </SidebarSection>
  )
}
