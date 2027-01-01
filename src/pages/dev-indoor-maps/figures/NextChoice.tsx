import { MapPin } from 'lucide-react'
import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { FigureMenu } from '@/components/FigureMenu'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { LegendItem } from '@/components/ui/map-panels'
import { EmptyHint } from '@/components/ui/result-list'
import { useElementSize } from '@/hooks/useElementSize'
import { Point, Rect } from '@/lib/chartMarks'
import { bars } from '@/lib/plotExport'
import { buildingNames } from '../campusLabels'
import { statsMapUrl } from '../campusStatsLink'
import type { StatPlace } from '../campusStatsTypes'
import { distanceClasses, figureTime, placeName, profileName } from '../campusStatsView'
import { storeyName } from '../mapFloors'
import type { FigureProps } from './figureTypes'
import { nextChoiceData, type ChoiceEntry } from './nextChoiceData'

const palette = ({ legend, missed }: FigureProps['classes']) => [...legend.map((item) => item.colour), missed]
const print = palette(distanceClasses(0, false))

interface GridProps {
  entries: ChoiceEntry[]
  colours: string[]
  index: number
  choose: (id: string) => void
}

function RoomGrid({ entries, colours, index, choose }: GridProps) {
  const ref = useRef<SVGSVGElement>(null)
  const { width } = useElementSize(ref)
  // Leave room below the squares for the selected room on a phone.
  const columns = Math.max(1, Math.ceil(Math.sqrt(entries.length * Math.max(1.25, width / 310))))
  const rows = Math.ceil(entries.length / columns)
  const cells = useMemo(
    () =>
      entries.map((entry, i) => (
        <Rect
          key={entry.id}
          x={10 * (i % columns)}
          y={10 * Math.floor(i / columns)}
          width={10}
          height={10}
          fill={colours[entry.group]}
          strokeWidth={1.3}
          className="cursor-pointer stroke-card hover:stroke-foreground"
          onClick={() => choose(entry.id)}
        >
          <title>
            {entry.label} · {entry.extraText}
          </title>
        </Rect>
      )),
    [entries, columns, colours, choose],
  )
  function move(event: KeyboardEvent) {
    const next = {
      Home: 0,
      End: entries.length - 1,
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index - columns,
      ArrowDown: index + columns,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    choose(entries[Math.min(entries.length - 1, Math.max(0, next))].id)
  }

  return (
    <svg
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label="Extra walking time by room"
      aria-valuemin={1}
      aria-valuemax={entries.length}
      aria-valuenow={index + 1}
      aria-valuetext={entries[index].label + ' · ' + entries[index].extraText}
      onKeyDown={move}
      width="100%"
      viewBox={`0 0 ${10 * columns} ${10 * rows}`}
      className="group/plot block select-none outline-none"
    >
      {cells}
      <g
        pointerEvents="none"
        transform={`translate(${10 * (index % columns) + 5} ${10 * Math.floor(index / columns) + 5})`}
      >
        <Point
          r={4.3}
          stroke="currentColor"
          strokeWidth={1.8}
          className="fill-card group-focus-visible/plot:[stroke-dasharray:4_1.5]"
        />
        <Point r={2} fill="currentColor" />
      </g>
    </svg>
  )
}

function Destination({
  label,
  place,
  seconds,
  lifts,
  unconfirmedLift,
}: {
  label: string
  place?: StatPlace
  seconds: number
  lifts?: number
  unconfirmedLift?: boolean
}) {
  return (
    <div className="space-y-0.5">
      <p className="flex items-baseline justify-between gap-1">
        <span className="text-xs text-muted-foreground">
          {label}
          {lifts ? ' · Uses a lift' : ''}
        </span>
        <strong>{figureTime(seconds)}</strong>
      </p>
      <p>{place ? placeName(place) : 'Listed destination'}</p>
      {unconfirmedLift && <p className="text-xs text-warning">Lift landing unconfirmed</p>}
    </div>
  )
}

export default function NextChoice({ target, profile, spread, classes }: FigureProps) {
  const [choice, choose] = useState<string>()
  const { entries, groups, initial, options } = useMemo(() => nextChoiceData(spread.rooms), [spread.rooms])
  const colours = useMemo(() => palette(classes), [classes])
  if (!entries.length) return <EmptyHint>No room has a listed route.</EmptyHint>
  const found = entries.findIndex((entry) => entry.id === choice)
  const index = found < 0 ? initial : found
  const selected = entries[index]
  const { walk, id } = selected
  const { room, next } = walk
  const noun = target === 'washroom' ? 'washroom' : 'door'
  const caveat =
    target === 'washroom'
      ? 'Listed washrooms may serve different groups.'
      : 'Only doors listed on the map are compared.'
  return (
    <div className="space-y-3 tabular-nums">
      <p className="text-sm text-muted-foreground">
        <strong className="text-foreground">
          {groups[0].count} of {entries.length} rooms with a route
        </strong>{' '}
        have a second {noun} within 5 extra seconds. Pick a square to compare walks.
      </p>
      <div className="grid items-center gap-4 md:grid-cols-[minmax(0,1fr)_18rem] md:gap-6">
        <FigureMenu
          className="space-y-3"
          build={() =>
            bars(
              `UNBC · Extra time to the next closest ${noun} · ${profileName[profile]}`,
              'Rooms',
              groups.map(({ label }) => label),
              [{ name: 'Rooms', colors: print, values: groups.map(({ count }) => count) }],
              false,
              profileName[profile] + '. Includes all ' + entries.length + ' rooms with a listed route. ' + caveat,
              true,
            )
          }
        >
          <RoomGrid entries={entries} colours={colours} index={index} choose={choose} />
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs sm:grid-cols-3">
            {groups.map(({ label, count }, i) => (
              <LegendItem
                key={label}
                className="justify-start gap-1.5 [&>span]:font-semibold"
                label={label}
                color={colours[i]}
                value={String(count)}
                swatchShape="square"
              />
            ))}
          </div>
        </FigureMenu>
        <div className="min-w-0 space-y-3 text-sm">
          <div className="space-y-1">
            <SelectField
              label="Compare walks from"
              value={id}
              options={options}
              searchable
              searchPlaceholder="Type a room number or name"
              onValueChange={choose}
            >
              {null}
            </SelectField>
            <p className="text-xs text-muted-foreground">
              {buildingNames[room.building] ?? 'Building ' + room.building} · {storeyName(room.storey)}
            </p>
          </div>
          <div aria-live="polite" aria-atomic className="space-y-2">
            <p className="text-lg font-semibold">
              <span className="sr-only">{selected.label} · </span>
              {selected.extraText}
            </p>
            <Destination
              label="Closest"
              place={walk.nearest}
              seconds={walk.seconds}
              lifts={walk.lifts}
              unconfirmedLift={walk.unconfirmedLift}
            />
            {next && <Destination label="Next closest" {...next} />}
          </div>
          <Button asChild size="sm" variant="outline">
            <Link to={statsMapUrl({ profile, nearest: target, from: { storey: room.storey, key: room.key } })}>
              <MapPin /> See options on map
            </Link>
          </Button>
          <p className="text-xs text-muted-foreground">{caveat}</p>
        </div>
      </div>
    </div>
  )
}
