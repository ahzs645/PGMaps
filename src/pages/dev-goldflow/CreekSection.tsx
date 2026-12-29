import { useMemo, useRef, useState } from 'react'
import { StyledSelect } from '@/components/ui/styled-select'
import { TilePane } from '@/components/ui/tiled-workspace'
import { useElementSize } from '@/hooks/useElementSize'
import { nearestOnStem } from '@/lib/goldflow/network'
import { MATERIALS, materialOf, rockLevelAt, rockMiss, type Study } from '@/lib/goldflow/study'
import { SectionPlot } from '../../../vendor/graph-kit/src/react/SectionPlot'
import type { Layer } from '../../../vendor/graph-kit/src/section'
import { AXIS_INK, digits, FIELD, roundTicks } from './look'

const COLOR = Object.fromEntries(MATERIALS.map(({ id, color }) => [id, color]))
const SURVEY_SHARE = 0.34

/** The ground under the creek, stretched out straight, with each hole moved square onto it. */
export function CreekSection({
  study,
  selected,
  onSelect,
}: {
  study: Study
  selected: string | null
  onSelect: (id: string) => void
}) {
  const [survey, setSurvey] = useState(study.surveys[0]?.id ?? 'none')
  const box = useRef<HTMLDivElement>(null)
  const { height } = useElementSize(box)
  const { network, holes } = study
  const { length, stem, station, reaches } = network
  const placed = useMemo(
    () =>
      holes
        .filter((hole) => !hole.level && Number.isFinite(hole.elevation))
        .map((hole) => ({ ...hole, ...nearestOnStem(network, hole.x, hole.y) }))
        .sort((a, b) => a.along - b.along),
    [holes, network],
  )
  const { layers, low, high } = useMemo(() => {
    const bed = stem.flatMap((reach) => [
      { x: station[reach], y: reaches[reach].z0 ?? null },
      { x: station[reach] + reaches[reach].length, y: reaches[reach].z1 ?? null },
    ])
    const rock = stem.map((reach) => ({
      x: station[reach],
      y: rockLevelAt(holes, reaches[reach].x0, reaches[reach].y0, reaches[reach].z0 ?? null),
    }))
    const sticks = placed.flatMap((hole) =>
      hole.log.map(({ from, to, unit }): Layer => {
        const down = Math.abs(Math.sin(((hole.site.dip ?? -90) * Math.PI) / 180))
        return {
          kind: 'stems',
          color: COLOR[materialOf(unit)],
          size: hole.site.id === selected ? 9 : 5,
          points: [{ x: hole.along, y: hole.elevation - from * down, to: hole.elevation - to * down }],
        }
      }),
    )
    const levels = [
      ...bed,
      ...rock,
      ...sticks.flatMap(({ points }) => points.flatMap(({ y, to }) => [{ y }, { y: to ?? null }])),
    ]
      .map(({ y }) => y)
      .filter((y) => y !== null)
    const [bottom, top] = levels.length ? [Math.min(...levels), Math.max(...levels)] : [0, 1]
    const room = (top - bottom || 1) * 0.08
    return {
      low: bottom - room,
      high: top + room,
      layers: [
        ...sticks,
        { kind: 'line', color: '#2563eb', size: 2, points: bed },
        { kind: 'line', color: COLOR.rock, size: 1.5, dash: [5, 4], points: rock },
      ] as Layer[],
    }
  }, [stem, station, reaches, holes, placed, selected])
  const miss = useMemo(() => rockMiss(holes), [holes])
  const line = study.surveys.find(({ id }) => id === survey) ?? null
  const readings = useMemo(() => {
    if (!line) return null
    const points = line.points
      .map(({ x, y, value }) => ({ x: nearestOnStem(network, x, y).along, y: value }))
      .sort((a, b) => a.x - b.x)
    const values = points.map(({ y }) => y)
    const [bottom, top] = values.reduce(([a, b], y) => [Math.min(a, y), Math.max(b, y)], [Infinity, -Infinity])
    const room = (top - bottom || 1) * 0.06
    return { points, low: bottom - room, high: top + room }
  }, [line, network])
  const stops = useMemo(() => placed.map(({ along }) => along), [placed])
  const at = (stop: number) => placed.filter(({ along }) => along === stop)
  const describe = (stop: number | null) =>
    stop === null
      ? `${placed.length} holes along ${digits(length)} m of creek`
      : at(stop)
          .map(
            ({ site, off, rock }) =>
              `${site.name}, ${digits(off)} m off the creek, rock ${rock === null ? 'depth not given' : `at ${digits(rock, 1)} m`}`,
          )
          .join('; ')
  const chosen = placed.find(({ site }) => site.id === selected)?.along ?? null
  const inset = { left: 48, right: 12, top: 8, bottom: 32 }
  const below = readings ? Math.max(90, Math.round(height * SURVEY_SHARE)) : 0
  const xTicks = (most: number) => roundTicks(0, length, most).map((value) => ({ value, label: digits(value) }))
  return (
    <TilePane
      title="Section along the creek"
      className="p-2"
      help={`Holes are moved square onto the creek, so one drilled well off it may not show what is under it. The dashed rock line is an estimate: the depth to rock in the holes, near ones counting most, taken off the creek bed.${
        miss
          ? ` With each of the ${miss.holes} holes hidden in turn, it was typically ${digits(miss.miss, 1)} m out.`
          : ''
      }`}
      heading={
        study.surveys.length > 0 && (
          <label className="flex min-w-0 items-center gap-2 pl-1 text-xs font-medium">
            <span className="shrink-0">With</span>
            <StyledSelect
              aria-label="Survey under the section"
              value={survey}
              onChange={(event) => setSurvey(event.target.value)}
              className={`${FIELD} w-44 min-w-0`}
            >
              <option value="none">no survey</option>
              {study.surveys.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </StyledSelect>
          </label>
        )
      }
    >
      {() => (
        <div className="flex min-h-0 flex-1 flex-col gap-1">
          <ul className="flex flex-wrap gap-x-3 gap-y-1 px-1 text-xs">
            {[...MATERIALS, { id: 'bed', label: 'Creek bed', color: '#2563eb' }].map(({ id, label, color }) => (
              <li key={id} className="flex items-center gap-1">
                <span className="size-2.5 rounded-sm" style={{ background: color }} aria-hidden />
                {label}
              </li>
            ))}
          </ul>
          <div ref={box} className="min-h-0 flex-1 overflow-hidden">
            <SectionPlot
              label="Holes, bed and rock along the creek"
              layers={layers}
              x={[0, length]}
              y={[low, high]}
              height={Math.max(130, height - below)}
              inset={inset}
              ink={AXIS_INK}
              xAxis={(frame) => ({ title: 'Metres along the creek', ticks: xTicks((frame.right - frame.left) / 90) })}
              yAxis={(frame) => ({
                grid: true,
                title: undefined,
                ticks: roundTicks(low, high, (frame.bottom - frame.top) / 32).map((value) => ({
                  value,
                  label: digits(value),
                })),
              })}
              rules={chosen === null ? [] : [{ x: chosen, dash: [2, 3], opacity: 0.6 }]}
              stops={stops}
              describe={describe}
              tip={describe}
              tipClassName="max-w-64 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm"
              onSelect={(stop) => {
                const hole = at(stop)[0]
                if (hole) onSelect(hole.site.id)
              }}
            />
            {readings && line && (
              <SectionPlot
                label={`${line.label} along the creek`}
                layers={[{ kind: 'dots', color: '#b45309', size: 1.6, points: readings.points }]}
                x={[0, length]}
                y={[readings.low, readings.high]}
                height={below}
                inset={{ ...inset, bottom: 6 }}
                ink={AXIS_INK}
                yAxis={(frame) => ({
                  grid: true,
                  ticks: roundTicks(readings.low, readings.high, (frame.bottom - frame.top) / 28).map((value) => ({
                    value,
                    label: digits(value),
                  })),
                })}
              />
            )}
          </div>
        </div>
      )}
    </TilePane>
  )
}
