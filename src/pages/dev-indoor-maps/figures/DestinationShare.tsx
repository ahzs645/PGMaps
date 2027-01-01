import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { MapPin } from 'lucide-react'
import { FigureMenu } from '@/components/FigureMenu'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { LegendItem } from '@/components/ui/map-panels'
import { EmptyHint } from '@/components/ui/result-list'
import { StatGroup } from '@/components/ui/stat-group'
import { useElementSize } from '@/hooks/useElementSize'
import { Rect } from '@/lib/chartMarks'
import { paletteContrast } from '@/lib/paletteScale'
import { categories } from '@/lib/plotExport'
import { buildingNames } from '../campusLabels'
import { statsMapUrl } from '../campusStatsLink'
import {
  climbText,
  distanceClasses,
  figureTime,
  metresText,
  placeName,
  profileName,
  roomNumber,
} from '../campusStatsView'
import { storeyName } from '../mapFloors'
import { destinationShares, shareTiles, type Destination } from './destinationShareData'
import type { FigureProps } from './figureTypes'

function reading({ place, count, median }: Destination) {
  return `${placeName(place)} · ${count} ${count === 1 ? 'room' : 'rooms'} · ${metresText(median)} median`
}

/** Size answers how many rooms share a destination, colour how far their typical walk is. */
export default function DestinationShare({ stats, spread, profile, target, classes }: FigureProps) {
  const { rows, places, covered, total } = useMemo(() => destinationShares(spread.rooms), [spread.rooms])
  const [choice, select] = useState('')
  const index = Math.max(
    0,
    rows.findIndex((row) => row.id === choice),
  )
  const selected = rows[index]
  const host = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(selected ? host : null, { box: 'content' })
  const height = Math.min(300, Math.max(210, width / 2))
  const tiles = useMemo(() => shareTiles(rows, width, height), [rows, width, height])
  if (!selected) return <EmptyHint>No room has a route to a listed destination.</EmptyHint>

  const { place, furthest } = selected
  const noun = target === 'washroom' ? 'washrooms' : 'doors'
  const label = `Closest ${noun} by room count`
  function move(event: KeyboardEvent) {
    const next = {
      Home: 0,
      End: rows.length - 1,
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      ArrowLeft: index - 1,
      ArrowDown: index - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    if (rows[next]) select(rows[next].id)
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        <strong className="text-foreground">
          {places} of {stats.targets(target).length}
        </strong>{' '}
        {noun} {places === 1 ? 'is' : 'are'} closest for{' '}
        <strong className="text-foreground">
          {covered} of {total} {total === 1 ? 'room' : 'rooms'}
        </strong>{' '}
        with a route. Each tile represents a {target === 'washroom' ? 'washroom' : 'door'} chosen by at least one room.
        Larger tiles mean more rooms.
      </p>
      <div className="grid items-center gap-4 md:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0 space-y-2">
          <FigureMenu
            ref={host}
            build={() => {
              const paper = distanceClasses(spread.p90, false)
              return categories(
                `${label} · ${profileName[profile]} · median walk in metres`,
                'Rooms',
                rows.map((row) => `${roomNumber(row.place) ?? placeName(row.place)} · ${metresText(row.median)}`),
                [
                  {
                    name: 'Rooms',
                    values: rows.map((row) => row.count),
                    colors: rows.map((row) => paper.colour(row.median)),
                  },
                ],
                true,
              )
            }}
          >
            <svg
              role="slider"
              aria-label={label}
              aria-valuemin={1}
              aria-valuemax={rows.length}
              aria-valuenow={index + 1}
              aria-valuetext={reading(selected)}
              tabIndex={0}
              onKeyDown={move}
              width={width}
              height={height}
              className="group/plot block select-none outline-none"
            >
              {tiles.map(({ row, x, y, w, h }) => {
                const colour = classes.colour(row.median)
                const ink = paletteContrast('#000000', colour) >= 4.5 ? '#000000' : '#ffffff'
                const number = roomNumber(row.place)
                const named = number && w >= 16 + number.length * 7 && h >= 46
                const size = Math.max(12, Math.min(28, Math.round(Math.sqrt(w * h) * 0.22)))
                const inset = Math.min(4, Math.min(w, h) * 0.14)
                return (
                  <g
                    key={row.id}
                    transform={`translate(${x} ${y})`}
                    onClick={() => select(row.id)}
                    className="group/tile cursor-pointer"
                  >
                    <title>{reading(row)}</title>
                    <Rect width={w} height={h} fill={colour} strokeWidth={2} className="stroke-card" />
                    <Rect
                      x={inset}
                      y={inset}
                      width={w - inset * 2}
                      height={h - inset * 2}
                      fill="none"
                      stroke={ink}
                      strokeWidth={2}
                      className={
                        row === selected
                          ? 'group-focus-visible/plot:[stroke-dasharray:5_2]'
                          : 'opacity-0 group-hover/tile:opacity-60'
                      }
                    />
                    {w >= 10 + String(row.count).length * 8 && h >= 20 && (
                      <text textAnchor="middle" fill={ink} className="tabular-nums">
                        <tspan x={w / 2} y={h / 2 + size * 0.36 - (named ? 7 : 0)} fontWeight="600" fontSize={size}>
                          {row.count}
                        </tspan>
                        {named && (
                          <tspan x={w / 2} dy={15} fontSize={11}>
                            {number}
                          </tspan>
                        )}
                      </text>
                    )}
                  </g>
                )
              })}
            </svg>
          </FigureMenu>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            Median walk
            {classes.legend.map(({ id, colour, label }) => (
              <LegendItem key={id} color={colour} label={label} swatchShape="square" />
            ))}
          </div>
        </div>
        <div className="min-w-0 space-y-3 text-sm">
          <div className="space-y-1">
            <StyledSelect
              aria-label="Inspect a destination"
              value={selected.id}
              options={rows.map((row) => {
                const number = roomNumber(row.place)
                return {
                  value: row.id,
                  label: placeName(row.place),
                  selectedLabel: target === 'exit' && number ? `Door ${number}` : undefined,
                }
              })}
              onValueChange={select}
            />
            <p className="text-xs text-muted-foreground">
              {buildingNames[place.building] ?? 'Building ' + place.building} · {storeyName(place.storey)}
            </p>
          </div>
          <StatGroup
            aria-label={placeName(place)}
            items={[
              { label: 'Rooms', value: selected.count },
              { label: 'On other floors', value: selected.otherFloors },
              { label: 'Median walk', value: metresText(selected.median) },
            ]}
          />
          <div className="space-y-1" aria-live="polite" aria-atomic>
            <p>Furthest room · {roomNumber(furthest.room) ?? placeName(furthest.room)}</p>
            <p className="text-xs text-muted-foreground">
              {metresText(furthest.metres)} · {figureTime(furthest.seconds)} ·{' '}
              {furthest.needsLift
                ? 'Requires a lift'
                : climbText({ floors: furthest.floors ?? 0, lifts: furthest.lifts ?? 0 })}
            </p>
            {furthest.unconfirmedLift && <p className="text-xs text-warning">Lift landing unconfirmed</p>}
          </div>
          <Button asChild size="sm" variant="outline">
            <Link
              to={statsMapUrl({
                profile,
                nearest: target,
                from: { storey: furthest.room.storey, key: furthest.room.key },
              })}
            >
              <MapPin /> Show this walk on the map
            </Link>
          </Button>
        </div>
      </div>
    </div>
  )
}
