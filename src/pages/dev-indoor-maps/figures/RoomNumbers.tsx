import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { MapPin } from 'lucide-react'
import { FigureMenu } from '@/components/FigureMenu'
import { FlowDiagram } from '@/components/FlowDiagram'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { EmptyHint } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { categories } from '@/lib/plotExport'
import { buildingNames } from '../campusLabels'
import { statsMapUrl } from '../campusStatsLink'
import { aTarget, metresText, figureTime, walkKind } from '../campusStatsView'
import { storeyName, type Storey } from '../mapFloors'
import { printInk } from './figureColours'
import type { FigureProps } from './figureTypes'
import { roomNumbers } from './roomNumbersData'

const roomCount = (n: number) => (n === 1 ? '1 room' : n + ' rooms')
const onFloor = (id: Storey) => (id === 'B' ? 'in the basement' : 'on ' + storeyName(id))

/** Every room number belongs on the diagram, even when there is no walk for the current target. */
export default function RoomNumbers({ stats, target, profile, spread, classes }: FigureProps) {
  const { rooms, initial, prefixes, options, otherFloor, example } = useMemo(
    () => roomNumbers(stats.rooms, spread.rooms),
    [stats.rooms, spread.rooms],
  )
  const [choice, choose] = useState<string>()
  if (!initial) return <EmptyHint>No numbered rooms in the main building.</EmptyHint>

  const selected = rooms.find((r) => r.id === choice) ?? example(initial.entries)
  const other = otherFloor(selected)
  const { room, first, flow, id, walk } = selected
  const { entries, floors, flows } = prefixes.find((p) => p.first === first)!
  const colour = classes.legend[3].colour
  const to = statsMapUrl({ profile, nearest: target, from: { key: room.key, storey: room.storey } })

  return (
    <div className="grid items-center gap-4 md:grid-cols-[minmax(0,1fr)_minmax(18rem,0.68fr)] md:gap-x-8">
      <div className="min-w-0 space-y-2 md:col-start-2 md:row-start-1 md:self-end">
        <p className="text-xs text-muted-foreground">First character after the dash</p>
        <SegmentedControl
          label="First character after the dash"
          size="sm"
          variant="solid"
          options={prefixes.map((p) => ({ value: p.first, label: p.first }))}
          value={first}
          onChange={(value) => choose(example(prefixes.find((p) => p.first === value)!.entries).id)}
        />
        <p className="text-sm" aria-live="polite">
          <strong>{roomCount(entries.length)}</strong>{' '}
          {floors.length === 1 ? onFloor(floors[0]) : 'on ' + floors.length + ' floors'}.
          {flows.length > 1 && (
            <span className="text-muted-foreground"> Wider bands mean more rooms. Pick one to see an example.</span>
          )}
        </p>
      </div>
      <FigureMenu
        className="md:col-start-1 md:row-span-2 md:row-start-1"
        build={() =>
          categories(
            'UNBC main building · ' + first + ' after the dash',
            'Rooms',
            flows.map((f) => f.from + ' · ' + storeyName(f.to)),
            [{ name: 'Rooms', color: printInk, values: flows.map((f) => f.value) }],
            true,
          )
        }
      >
        <FlowDiagram
          flows={flows}
          targetOrder={floors}
          headings={['Number', 'Rooms', 'Map floor']}
          colour={colour}
          label={({ from, to, value }) => `${from} · ${roomCount(value)} ${onFloor(to)}`}
          selected={flow}
          onSelect={(key) => choose(example(flows.find((f) => f.id === key)!.matches).id)}
        />
      </FigureMenu>
      <div className="min-w-0 space-y-3 md:self-start">
        <SelectField
          label="Find a room in the main building"
          options={options}
          searchable
          searchPlaceholder="Type a room number"
          value={id}
          onValueChange={choose}
        >
          {null}
        </SelectField>
        <div className="space-y-1" aria-live="polite" aria-atomic>
          <p className="text-sm font-medium">
            <span className="sr-only">{selected.number} · </span>
            {buildingNames[room.building] ?? 'Building ' + room.building} · {storeyName(room.storey)}
          </p>
          <p className="text-xs text-muted-foreground">
            {walk ? (
              <>
                {metresText(walk.metres)} to {aTarget[target]} · {figureTime(walk.seconds)}
                {walk.lifts ? ' · Uses a lift' : null}
                {walk.unconfirmedLift && ' · Lift landing unconfirmed'}
              </>
            ) : (
              <>
                No {walkKind(profile)} to {aTarget[target]} on the public network.
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button asChild size="sm" variant="outline">
            <Link to={to}>
              <MapPin /> {walk ? 'Show walk on map' : 'Show room on map'}
            </Link>
          </Button>
          {other && (
            <TextButton className="text-left text-link-hover hover:underline" onClick={() => choose(other.id)}>
              Compare {other.number} {onFloor(other.room.storey)}
              {other.walk &&
                !other.walk.unconfirmedLift &&
                ' · ' + metresText(other.walk.metres) + (other.walk.lifts ? ' with a lift' : '')}
            </TextButton>
          )}
        </div>
      </div>
    </div>
  )
}
