import { useState } from 'react'
import { FigureMenu } from '@/components/FigureMenu'
import { sectionFigure, type Layer } from '@/lib/section'
import { CorridorPlot } from './shell/CorridorPlot'
import { wireElevation } from '@pgmaps/geo-toolkit/calculations/power-lines'
import { SidebarSection } from '@/components/ui/map-panels'
import { study } from './transmission'

export function GapProfile({ index, visible, toggle }: { index: number; visible: boolean; toggle: () => void }) {
  const span = study.spans[index]
  const [read, setRead] = useState<{ t: number; gap: number } | null>(null)
  if (!span) return null
  const points = span.gaps.filter((g) => g !== null)
  const minimum = Math.min(...points.map((p) => p.gap))
  const high = Math.max(...span.bands.flatMap((w) => [w.start, w.end])) + 2
  const low = Math.min(...span.ground.filter((z) => z !== null)) - 1
  const wire = span.bands[1]
  // Percent of the way along the span.
  const along = (i: number) => (100 * i) / 48
  const gapLayer = (rows: typeof points, color: string, tight: boolean): Layer[] => {
    const at = rows.map((p) => ({ x: 100 * p.t, y: p.z, to: p.z + p.gap }))
    return [
      { kind: 'stems', color, size: tight ? 2 : 1, opacity: tight ? 1 : 0.46, points: at },
      { kind: 'dots', color, size: tight ? 2.7 : 1.2, points: at.map(({ x, y }) => ({ x, y })) },
    ]
  }
  const layers: Layer[] = [
    { kind: 'area', name: 'Ground', color: '#7c7360', points: span.ground.map((z, i) => ({ x: along(i), y: z })) },
    {
      kind: 'line',
      name: 'Wire',
      color: '#fff2c4',
      print: '#b45309',
      size: 1.6,
      points: span.ground.map((_, i) => ({ x: along(i), y: wireElevation(wire.start, wire.end, wire.sag, i / 48) })),
    },
    ...gapLayer(points, '#71dfc5', false),
    ...gapLayer(
      points.filter((p) => p.gap === minimum),
      '#ffbf54',
      true,
    ),
  ]
  return (
    <SidebarSection title="Vegetation · July 2024">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={visible} onChange={toggle} />
        Show gaps on map
      </label>
      <FigureMenu
        className="my-2"
        build={() =>
          sectionFigure({
            title: 'Vegetation under the centre wire',
            xLabel: 'Position along span (%)',
            unit: 'Elevation (m)',
            layers: [
              ...layers,
              {
                kind: 'stems',
                name: 'Possible vegetation',
                span: 'gap to the wire',
                color: '#0f766e',
                points: points.map((p) => ({ x: 100 * p.t, y: p.z, to: p.z + p.gap })),
              },
            ],
          })
        }
      >
        <CorridorPlot
          label="Vertical profile of fitted wires, possible vegetation and ground"
          layers={layers}
          x={[0, 100]}
          y={[low, high]}
          height={(width) => width * 0.375}
          stops={points.map((p) => 100 * p.t)}
          onCursor={(at) => setRead(at === null ? null : (points.find((p) => 100 * p.t === at) ?? null))}
          describe={(at) => {
            const p = points.find((p) => 100 * p.t === at)
            return p
              ? `${Math.round(100 * p.t)}% along: vertical gap ${p.gap.toFixed(1)} m`
              : `Minimum vertical gap ${minimum.toFixed(1)} m`
          }}
        />
      </FigureMenu>

      <div className="flex justify-between text-xs">
        <span className="text-warning">
          {read
            ? `Gap at ${Math.round(100 * read.t)}%: ${read.gap.toFixed(1)} m`
            : points.length
              ? `Min. vertical gap ${minimum.toFixed(1)} m`
              : 'No returns'}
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
