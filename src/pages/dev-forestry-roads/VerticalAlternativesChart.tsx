import { useMemo } from 'react'
import { FigureMenu } from '@/components/FigureMenu'
import { insetBox } from '@/components/ui/inset-box'
import { cn } from '@/lib/utils'
import {
  frameTicks,
  SECTION_TIP,
  sectionFigure,
  SectionPlot,
  valueAt,
  type AxisInk,
  type AxisSpec,
  type Frame,
  type Layer,
  type LayerPoint,
} from '@/lib/section'
import type { RoadAnalysis } from './types'
import { MAX_VERTICAL_ALTERNATIVES } from './verticalAlternatives'

export interface ComparedProfile {
  id: string
  name: string
  color: string
  stations: RoadAnalysis['stations']
}
const INK: AxisInk = { grid: 'hsl(var(--border))', fontSize: 10.5, halo: 'hsl(var(--background))' }
const INSET = { left: 38, right: 12, top: 12, bottom: 22 }
const Y_AXIS = (frame: Frame): AxisSpec => ({
  grid: true,
  ticks: frameTicks(frame, 'y', 28).map((value) => ({ value, label: String(value) })),
})

/** Every vertical alternative of one road on the same axes, the active one drawn heavier. */
export function VerticalAlternativesChart({
  profiles,
  activeId,
  length,
}: {
  profiles: readonly ComparedProfile[]
  activeId?: string
  length: number
}) {
  // The editor makes the list again on every keystroke; the analyses in it stay the same objects.
  const key = profiles.map((p) => `${p.id}\n${p.name}\n${p.color}`).join('\n')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lines = useMemo(() => readLines(profiles), [key, ...padded(profiles.map((p) => p.stations))])
  const layers = useMemo<Layer[]>(
    () =>
      lines.rows.map((row) => ({
        kind: 'line',
        name: row.name,
        title: row.name,
        color: row.color,
        size: row.id === activeId ? 3 : 1.4,
        points: row.points,
      })),
    [lines, activeId],
  )
  const { extent, stops, rows } = lines
  if (!extent) return null
  // Room for the active line's full width at the lowest and highest point.
  const pad = (extent[1] - extent[0]) * 0.02
  const readings = (x: number) => rows.map((row) => ({ ...row, y: valueAt(row.points, x) }))
  const xAxis = (frame: Frame): AxisSpec => {
    // The road's own ends stay; round distances between them show where there is room.
    const between = frameTicks(frame, 'x', 90).filter(
      (value) => frame.x(value) > frame.left + 40 && frame.x(value) < frame.right - 70,
    )
    return {
      ticks: [
        { value: 0, label: '0 m', anchor: 'start' },
        ...between.map((value) => ({ value, label: String(value) })),
        { value: length, label: `${length.toFixed(0)} m`, anchor: 'end' },
      ],
    }
  }
  return (
    <FigureMenu
      build={() =>
        sectionFigure({ title: 'Profiles on this road', xLabel: 'Chainage (m)', unit: 'Elevation (m)', layers })
      }
    >
      <SectionPlot
        className={cn(insetBox({ padding: 'none', tone: 'background' }))}
        label="Vertical alternatives profile overlay"
        layers={layers}
        x={[0, length]}
        y={[extent[0] - pad, extent[1] + pad]}
        height={(width) => Math.round(Math.min(240, Math.max(130, width * 0.3)))}
        inset={INSET}
        xAxis={xAxis}
        yAxis={Y_AXIS}
        ink={INK}
        stops={stops}
        readings={readings}
        describe={(x) =>
          x === null
            ? `${rows.length} ${rows.length === 1 ? 'profile' : 'profiles'}, ${extent[0].toFixed(0)} to ${extent[1].toFixed(0)} m`
            : `${x.toFixed(0)} m: ${readings(x)
                .map((row) => `${row.name} ${row.y === null ? 'not known' : `${row.y.toFixed(1)} m`}`)
                .join(', ')}`
        }
        tipClassName={SECTION_TIP}
        tip={(x) => (
          <>
            <p className="font-medium">{x.toFixed(0)} m</p>
            {readings(x).map((row) => (
              <p key={row.id} className={cn('flex items-center gap-1', row.id === activeId && 'font-medium')}>
                <span className="size-2 shrink-0 rounded-full" style={{ background: row.color }} />
                <span className="truncate">{row.name}</span>
                {row.y === null ? '—' : `${row.y.toFixed(1)} m`}
              </p>
            ))}
          </>
        )}
      />
    </FigureMenu>
  )
}

/** Hook dependencies keep one length. */
const padded = <T,>(list: T[]) => Array.from({ length: MAX_VERTICAL_ALTERNATIVES }, (_, i) => list[i])

function readLines(profiles: readonly ComparedProfile[]) {
  let low = Infinity,
    high = -Infinity
  const at = new Set<number>()
  const rows = profiles.map(({ stations, ...profile }) => {
    const points: LayerPoint[] = stations.map((s) => {
      if (s.designElevation !== null) {
        low = Math.min(low, s.designElevation)
        high = Math.max(high, s.designElevation)
      }
      at.add(s.chainage)
      return { x: s.chainage, y: s.designElevation }
    })
    return { ...profile, points }
  })
  const extent: [number, number] | null = low <= high ? [low, Math.max(high, low + 1)] : null
  return { rows, extent, stops: [...at].sort((a, b) => a - b) }
}
