import { useMemo, useRef, useState } from 'react'
import { StyledSelect } from '@/components/ui/styled-select'
import { TilePane } from '@/components/ui/tiled-workspace'
import { useElementSize } from '@/hooks/useElementSize'
import { criticalShear, type GrainKind } from '@/lib/goldflow/grain'
import type { Study } from '@/lib/goldflow/study'
import { restingByReach, type TransportRun } from '@/lib/goldflow/transport'
import type { Flow } from '@/lib/goldflow/water'
import { SectionPlot } from '../../../vendor/graph-kit/src/react/SectionPlot'
import type { LayerPoint, Rule } from '../../../vendor/graph-kit/src/section'
import { AXIS_INK, digits, FIELD, roundTicks, sizeText, STATE_LOOK } from './look'
import { SIZES } from './settings'

const MEASURES = {
  resting: { label: 'Grains at rest', unit: 'grains', color: STATE_LOOK[3].color },
  shear: { label: 'Pull on the bed', unit: 'Pa', color: '#2563eb' },
  speed: { label: 'Water speed', unit: 'm/s', color: '#0d9488' },
  depth: { label: 'Water depth', unit: 'm', color: '#0891b2' },
  bed: { label: 'Bed level', unit: 'm', color: '#78716c' },
} as const
type Measure = keyof typeof MEASURES

/** One thing at a time from the top of the main creek to its mouth. */
export function AlongCreek({
  study,
  run,
  water,
  kind,
  size,
}: {
  study: Study
  run: TransportRun
  water: Flow
  kind: GrainKind
  size: number | null
}) {
  const [measure, setMeasure] = useState<Measure>('resting')
  const box = useRef<HTMLDivElement>(null)
  const { height } = useElementSize(box)
  const { stem, reaches, station, length } = study.network
  const { label, unit, color } = MEASURES[measure]
  const { values, points, low, high } = useMemo(() => {
    const resting = measure === 'resting' ? restingByReach(run, reaches.length, size) : null
    const of = (reach: number) =>
      resting
        ? resting[reach]
        : measure === 'bed'
          ? reaches[reach].z0
          : water[measure as 'shear' | 'speed' | 'depth'][reach]
    const read = stem.map((reach) => of(reach) ?? NaN)
    const known = read.filter(Number.isFinite)
    const top = Math.max(...known, Number.EPSILON)
    const bottom = measure === 'bed' ? Math.min(...known) : 0
    const room = (top - bottom) * 0.08
    // Every value holds for the whole of its reach.
    const steps: LayerPoint[] = stem.flatMap((reach, index) => {
      const y = Number.isFinite(read[index]) ? read[index] : null
      return [
        { x: station[reach], y },
        { x: station[reach] + reaches[reach].length, y: measure === 'bed' ? (reaches[reach].z1 ?? null) : y },
      ]
    })
    return { values: read, points: steps, low: measure === 'bed' ? bottom - room : 0, high: top + room }
  }, [measure, run, water, size, reaches, stem, station])
  const middles = useMemo(
    () => stem.map((reach) => station[reach] + reaches[reach].length / 2),
    [stem, station, reaches],
  )
  const describe = (stop: number | null) => {
    if (stop === null) return `${label} along ${digits(length)} m of creek`
    const index = middles.indexOf(stop)
    return `${digits(station[stem[index]])} m along: ${digits(values[index], unit === 'grains' ? 0 : 2)} ${unit}`
  }
  const rules: Rule[] =
    measure === 'shear'
      ? SIZES.map((each, index) => ({ each, index, y: criticalShear(each, kind) }))
          .filter(({ index, y }) => y < high && (size === null || size === index))
          .map(({ each, y }) => ({ y, label: `moves ${sizeText(each)}`, dash: [4, 3] }))
      : []
  return (
    <TilePane
      title="Along the creek"
      className="p-2"
      help={
        measure === 'shear'
          ? 'A grain moves where the water’s pull on the bed is above the dashed line for its size.'
          : 'The main creek from its top, on the left, to its mouth. Side streams are left out.'
      }
      heading={
        <StyledSelect
          aria-label="What to show along the creek"
          value={measure}
          onChange={(event) => setMeasure(event.target.value as Measure)}
          className={`${FIELD} w-44`}
        >
          {(Object.keys(MEASURES) as Measure[]).map((key) => (
            <option key={key} value={key}>
              {MEASURES[key].label} ({MEASURES[key].unit})
            </option>
          ))}
        </StyledSelect>
      }
    >
      {() => (
        <div ref={box} className="min-h-0 flex-1">
          {values.some(Number.isFinite) ? (
            <SectionPlot
              label={`${label} along the creek`}
              layers={[
                { kind: 'area', points, color, opacity: 0.25 },
                { kind: 'line', points, color, size: 1.5 },
              ]}
              x={[0, length]}
              y={[low, high]}
              height={Math.max(120, height)}
              inset={{ left: 48, bottom: 34, top: 10, right: 12 }}
              ink={AXIS_INK}
              xAxis={(frame) => ({
                title: 'Metres along the creek',
                ticks: roundTicks(0, length, (frame.right - frame.left) / 90).map((value) => ({
                  value,
                  label: digits(value),
                })),
              })}
              yAxis={(frame) => ({
                grid: true,
                ticks: roundTicks(low, high, (frame.bottom - frame.top) / 36).map((value) => ({
                  value,
                  label: digits(value, 2),
                })),
              })}
              rules={rules}
              stops={middles}
              describe={describe}
              tip={describe}
              tipClassName="rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm"
            />
          ) : (
            <p className="p-2 text-xs text-muted-foreground">This study has no bed levels.</p>
          )}
        </div>
      )}
    </TilePane>
  )
}
