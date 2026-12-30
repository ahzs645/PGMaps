import { useMemo, useRef, useState } from 'react'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { NumberField } from '@/components/ui/form-field'
import { MapCircleLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { StyledSelect } from '@/components/ui/styled-select'
import { TilePane } from '@/components/ui/tiled-workspace'
import { useElementSize } from '@/hooks/useElementSize'
import { placeAlong } from '@/lib/goldflow/network'
import { atRest, type StorageRun } from '@/lib/goldflow/storage'
import { coverOf, STANDOUTS, standouts, stayerBetween, staysOf, type StandoutId, type Stay } from '@/lib/goldflow/story'
import type { Study } from '@/lib/goldflow/study'
import { Timeline } from '../../../vendor/graph-kit/src/interactive/Timeline'
import { AXIS, digits, FIELD, pointFeatures, REST_LOOK, sizeText } from './look'
import { SIZES } from './settings'

const COLOR = '#c026d3'
export const GRAIN_KEY = { label: 'The one grain', color: COLOR, shape: 'dot' as const }

type Choice = StandoutId | 'zone' | 'number'
const THEN: Record<Stay['then'], string> = { stayed: 'Still there', moved: 'Moved on', gone: 'Left the creek' }

/** The grain a person follows: one that did something most, one left in the chosen zone, or any by its number. */
export function useGrain(
  run: StorageRun,
  { edges, zone, first }: { edges: readonly number[]; zone: number; first: number },
) {
  const [choice, setChoice] = useState<Choice>('buried')
  const [number, setNumber] = useState(0)
  const found = useMemo(() => standouts(run), [run])
  const at = Math.min(zone, edges.length - 2)
  const stayer = useMemo(() => stayerBetween(run, first, edges[at], edges[at + 1]), [run, first, edges, at])
  const options: { id: Choice; label: string; grain: number | null }[] = [
    ...STANDOUTS.map(({ id, label }) => ({ id, label, grain: found[id] })),
    { id: 'zone', label: `Never moved, in zone ${at + 1}`, grain: stayer },
    { id: 'number', label: 'By its number', grain: Math.min(number, run.count - 1) },
  ]
  const wanted = options.find(({ id }) => id === choice)!
  // A new run may have no such grain; any grain has a number.
  const chosen = wanted.grain === null ? options.at(-1)! : wanted
  return {
    grain: chosen.grain!,
    choice: chosen.id,
    options,
    onChoice: (next: Choice) => {
      // Going by number starts from the grain on show.
      if (next === 'number') setNumber(chosen.grain!)
      setChoice(next)
    },
    onNumber: setNumber,
  }
}

/** Where the grain is at the end of a day, if it is still in the creek. */
export function GrainMark({ study, run, grain, day }: { study: Study; run: StorageRun; grain: number; day: number }) {
  const at = day * run.count + grain
  const rest = run.rest[at]
  const along = run.along[at]
  const there = rest !== 0 && REST_LOOK[rest] !== REST_LOOK.at(-1)
  const data = useMemo(() => {
    const [x, y] = placeAlong(study.network, along)
    return pointFeatures(there ? [{ place: study.toLonLat(x, y), properties: { id: grain } }] : [])
  }, [study, along, there, grain])
  return (
    <MapCircleLayer
      data={data}
      color={COLOR}
      strokeColor="#ffffff"
      strokeWidth={2}
      radius={7}
      layerOrder={8}
      pickPriority={3}
      hoverHtml={() =>
        mapTooltipHtml({
          title: `Grain ${grain + 1}`,
          rows: [
            ['Size', sizeText(SIZES[run.size[grain]])],
            [`Day ${day + 1}`, REST_LOOK[rest].label],
            ['Along the creek', `${digits(along)} m`],
          ],
        })
      }
    />
  )
}

/** One grain through the days: the gravel over it against the flow, and each place it lay. */
export function GrainPane({
  run,
  days,
  chosen: { grain, choice, options, onChoice, onNumber },
  dateOf,
  busy,
  day,
  onDay,
}: {
  run: StorageRun
  days: readonly { discharge: number }[]
  chosen: ReturnType<typeof useGrain>
  dateOf: (day: number) => string
  busy: boolean
  day: number
  onDay: (day: number) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const { width, height } = useElementSize(box)
  const rows = useMemo(() => {
    const cover = coverOf(run, grain)
    return days.map(({ discharge }, index) => ({
      x: index + 1,
      flow: discharge,
      cover: cover[index] === null ? null : cover[index] * 1000,
    }))
  }, [run, grain, days])
  const stays = useMemo(() => staysOf(run, grain), [run, grain])
  const at = day * run.count + grain
  const now = atRest(run.rest[at])
    ? `${digits(run.cover[at] * 1000)} mm of gravel`
    : REST_LOOK[run.rest[at]].label.toLowerCase()
  return (
    <TilePane
      title="One grain"
      className="p-2"
      loading={busy}
      aside={`${sizeText(SIZES[run.size[grain]])}, day ${day + 1}: ${now}`}
      help="The gravel over the grain at the end of each day. The line breaks while the grain is moving. It can only move when no gravel covers it and the water pulls hard enough. A move and a new rest within one day do not show, except that the grain is then somewhere else."
      heading={
        <label className="flex min-w-0 items-center gap-2 pl-1 text-xs font-medium">
          <span className="shrink-0">One grain</span>
          <StyledSelect
            aria-label="Which grain"
            value={choice}
            onChange={(event) => onChoice(event.target.value as Choice)}
            className={`${FIELD} w-48 min-w-0`}
          >
            {options.map(({ id, label, grain: found }) => (
              <option key={id} value={id} disabled={found === null}>
                {label}
              </option>
            ))}
          </StyledSelect>
        </label>
      }
    >
      {() => (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {choice === 'number' && (
            <NumberField
              label={`Grain (1 to ${digits(run.count)})`}
              min={1}
              max={run.count}
              value={grain + 1}
              updateOn="commit"
              onValueChange={(next) => onNumber(Math.round(next) - 1)}
            />
          )}
          <div ref={box} className="min-h-32 flex-1 overflow-hidden">
            {width > 0 && height > 60 && (
              <Timeline
                label={`Gravel over grain ${grain + 1}, and the flow`}
                width={width}
                height={height}
                rows={rows}
                series={[
                  { id: 'flow', label: 'Flow (m³/s)', color: '#2563eb', axis: 'right' },
                  { id: 'cover', label: 'Gravel over it (mm)', color: COLOR },
                ]}
                xAxis={{ label: 'Day', format: (value) => String(Math.round(value)) }}
                yAxis={{ label: 'mm', width: 46 }}
                rightAxis={{ label: 'm³/s', width: 44, color: '#2563eb' }}
                axisStyle={AXIS}
                cursor={day}
                onCursor={(index) => index !== null && onDay(index)}
                formatTooltipX={(value) => `Day ${value} (${dateOf(value - 1)})`}
                formatValue={(value, { id }) => digits(value, id === 'flow' ? 2 : 0)}
              />
            )}
          </div>
          <div className="max-h-[45%] overflow-auto">
            <EngineeringTable rowHeaders>
              <thead className="sticky top-0">
                <tr>
                  <ColumnHeader label="Days" className="text-left" />
                  <ColumnHeader label="Lay at" unit="m along" />
                  <ColumnHeader label="Gravel over it" unit="mm, least to most" />
                  <ColumnHeader label="Days bare" />
                  <ColumnHeader label="Then" />
                </tr>
              </thead>
              <tbody>
                {stays.map(({ from, to, along, least, most, bare, then }) => (
                  <tr key={from}>
                    <th scope="row">{from === to ? from + 1 : `${from + 1} to ${to + 1}`}</th>
                    <td>{digits(along)}</td>
                    <td>
                      {digits(least * 1000)} to {digits(most * 1000)}
                    </td>
                    <td>{digits(bare)}</td>
                    <td>{THEN[then]}</td>
                  </tr>
                ))}
              </tbody>
            </EngineeringTable>
          </div>
        </div>
      )}
    </TilePane>
  )
}
