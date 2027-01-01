import { scaleLinear } from 'd3'
import { MapPin } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FigureMenu } from '@/components/FigureMenu'
import { SelectField } from '@/components/ui/form-field'
import { EmptyHint } from '@/components/ui/result-list'
import { useElementSize } from '@/hooks/useElementSize'
import { LiveLine, Point, Rect } from '@/lib/chartMarks'
import * as plots from '@/lib/plotExport'
import { buildingNames } from '../campusLabels'
import { figureTargets, statsMapUrl, type FigureTarget } from '../campusStatsLink'
import { statTargets } from '../campusStatsTypes'
import { aTarget, metresText, placeName, profileName, roomNumber } from '../campusStatsView'
import { useDark } from '../useDark'
import { destinationColours } from './figureColours'
import type { FigureProps } from './figureTypes'
import { roomUsesData, type RoomUseRow } from './roomUsesData'

const ink = destinationColours(false)
const columns = 'grid grid-cols-[6rem_minmax(0,1fr)_1.25rem] items-center sm:grid-cols-[9rem_5rem_minmax(0,1fr)_6rem]'

function Mark({
  kind,
  colour,
  active,
  x,
  y,
}: {
  kind: FigureTarget
  colour: string
  active: boolean
  x: number
  y: number
}) {
  const paint = { stroke: colour, strokeWidth: 2, fill: active ? colour : 'hsl(var(--card))' }
  return kind === 'washroom' ? (
    <Point cx={x} cy={y} r={5} {...paint} />
  ) : (
    <Rect x={x - 4.5} y={y - 4.5} width={9} height={9} {...paint} />
  )
}

type PlotProps = Pick<FigureProps, 'profile' | 'target'> & { rows: RoomUseRow[]; area: string; caption: string }

function Comparison({ rows, target, profile, area, caption }: PlotProps) {
  const navigate = useNavigate()
  const colours = destinationColours(useDark())
  const axis = useRef<SVGSVGElement>(null)
  const { width } = useElementSize(axis)
  const max = Math.max(1, ...rows.flatMap((row) => [row.washroom, row.exit]))
  const pad = Math.round(max).toString().length * 8 + 11
  const x = scaleLinear([0, max], [pad, Math.max(pad, width - pad)]).nice(5)
  const ticks = x.ticks(Math.max(2, Math.floor(width / 90)))
  return (
    <FigureMenu
      className="text-xs tabular-nums"
      build={() =>
        plots.bars(
          `UNBC · Median walking distance by room use · ${area} · ${profileName[profile]}`,
          'm',
          rows.map((row) => row.label + ' (' + row.count + '/' + row.total + ')'),
          figureTargets.map((kind) => ({
            name: statTargets[kind],
            color: ink[kind],
            values: rows.map((row) => row[kind]),
          })),
          false,
          `${profileName[profile]}. ${area}. ${caption}`,
          true,
        )
      }
    >
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        {figureTargets.map((kind) => (
          <span key={kind} className={`inline-flex items-center gap-1.5 ${kind === target ? 'font-semibold' : ''}`}>
            <svg aria-hidden="true" width="14" height="14">
              <Mark kind={kind} x={7} y={7} colour={colours[kind]} active={kind === target} />
            </svg>
            {statTargets[kind]}
          </span>
        ))}
      </div>
      <div aria-hidden="true" className={columns + ' text-muted-foreground'}>
        <span>Room use</span>
        <span className="hidden sm:block">Rooms</span>
        <svg ref={axis} width="100%" height={24} fill="currentColor">
          {ticks.map((tick) => (
            <text key={tick} x={x(tick)} y={16} textAnchor="middle">
              {tick} m
            </text>
          ))}
        </svg>
        <span className="hidden text-right sm:block">Map example</span>
      </div>
      {rows.map((row) => {
        const { storey, key } = row.example
        const count = row.count + ' / ' + row.total
        const rooms = row.total === 1 ? '1 room' : `${row.count} of ${row.total} rooms`
        // Separate nearly touching marks vertically, keeping each at its measured distance.
        const offset = Math.abs(x(row.washroom) - x(row.exit)) < 14 ? 7 : 0
        const points = { washroom: { x: x(row.washroom), y: 21 - offset }, exit: { x: x(row.exit), y: 21 + offset } }
        const left = row.washroom <= row.exit ? 'washroom' : 'exit'
        return (
          <button
            key={row.label}
            type="button"
            className={
              columns +
              ' w-full rounded text-left outline-none hover:bg-muted/70 focus-visible:bg-selected focus-visible:font-semibold'
            }
            aria-label={`${row.label}, ${rooms}. Median walks to a washroom ${metresText(row.washroom)}, to a way out ${metresText(row.exit)}. Map the walk from ${placeName(row.example)} to ${aTarget[target]}.`}
            onClick={() => navigate(statsMapUrl({ nearest: target, profile, from: { storey, key } }))}
          >
            <span className="font-medium">
              {row.label}
              <span className="block font-normal text-muted-foreground sm:hidden">{count}</span>
            </span>
            <span className="hidden text-muted-foreground sm:block">{count}</span>
            <svg aria-hidden="true" width="100%" height={42} fill="currentColor">
              {ticks.map((tick) => (
                <line key={tick} x1={x(tick)} x2={x(tick)} y2={42} stroke="currentColor" strokeOpacity={0.1} />
              ))}
              <LiveLine points={[points.washroom, points.exit]} strokeOpacity={0.35} strokeWidth={3} />
              {figureTargets.map((kind) => (
                <g key={kind}>
                  <Mark kind={kind} {...points[kind]} colour={colours[kind]} active={target === kind} />
                  <text
                    x={points[kind].x + (kind === left ? -9 : 9)}
                    y={points[kind].y + 4}
                    textAnchor={kind === left ? 'end' : 'start'}
                    fontWeight={kind === target ? 700 : 400}
                  >
                    {Math.round(row[kind])}
                  </text>
                </g>
              ))}
            </svg>
            <span className="flex items-center justify-end gap-1.5 text-muted-foreground">
              <MapPin className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{roomNumber(row.example) ?? 'Map'}</span>
            </span>
          </button>
        )
      })}
    </FigureMenu>
  )
}

export default function RoomUses({ stats, target, profile }: FigureProps) {
  const [building, setBuilding] = useState('')
  const buildings = useMemo(() => [...new Set(stats.rooms.map((room) => room.building))].sort(), [stats])
  const { paired, total, unconfirmed, rows } = useMemo(
    () => roomUsesData(stats, target, profile, building),
    [stats, target, profile, building],
  )
  const caption = `Median walks for ${paired} of ${total} rooms with routes to both destinations.`
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          <strong className="text-foreground">
            {paired} of {total} rooms
          </strong>{' '}
          have both walks{paired ? ' and count toward the medians' : ''}.
        </p>
        <SelectField
          label="Building for room comparison"
          hideLabel
          fieldClassName="w-full max-w-xs"
          value={building}
          onValueChange={setBuilding}
        >
          <option value="">Whole campus</option>
          {buildings.map((id) => (
            <option key={id} value={id}>
              {buildingNames[id] ? id + ' · ' + buildingNames[id] : 'Building ' + id}
            </option>
          ))}
        </SelectField>
      </div>
      {rows.length ? (
        <>
          <Comparison
            rows={rows}
            target={target}
            profile={profile}
            area={building ? 'Building ' + building : 'Whole campus'}
            caption={caption}
          />
          <p className="text-xs leading-5 text-muted-foreground">
            Room uses are inferred from names. Choose a row to map the walk closest to the group’s median distance to{' '}
            {aTarget[target]}.
            {unconfirmed > 0 &&
              ` Routes from ${unconfirmed} ${unconfirmed === 1 ? 'room' : 'rooms'} include a lift with an unconfirmed landing.`}
          </p>
        </>
      ) : (
        <EmptyHint>Try another building or route setting to compare distances.</EmptyHint>
      )}
    </>
  )
}
