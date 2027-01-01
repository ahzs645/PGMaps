import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { MapPin } from 'lucide-react'
import { FigureMenu } from '@/components/FigureMenu'
import { FlowDiagram } from '@/components/FlowDiagram'
import { Button } from '@/components/ui/button'
import { EmptyHint } from '@/components/ui/result-list'
import { bars } from '@/lib/plotExport'
import { buildingNames } from '../campusLabels'
import { statsMapUrl } from '../campusStatsLink'
import { statTargets } from '../campusStatsTypes'
import { metresText, placeName, profileName, roomNumber, figureTime } from '../campusStatsView'
import { buildingFlows } from './buildingFlowData'
import { printInk } from './figureColours'
import type { FigureProps } from './figureTypes'

const roomCount = (n: number) => (n === 1 ? '1 room' : `${n} rooms`)
const building = (id: string) => [id, buildingNames[id]].filter(Boolean).join(' ')

export default function BuildingFlows({ spread, target, profile, classes }: FigureProps) {
  const { measured, across, flows, largest } = useMemo(() => buildingFlows(spread.rooms), [spread.rooms])
  const [choice, setChoice] = useState<string>()
  const pair = flows.find((item) => item.id === choice) ?? largest
  if (!pair) {
    return (
      <EmptyHint>
        {measured ? 'Every measured walk ends in the building where it starts.' : 'No building pairs to compare.'}
      </EmptyHint>
    )
  }
  const { furthest } = pair
  const { room, nearest } = furthest
  const name = statTargets[target]
  const colour = classes.legend[3].colour
  const to = statsMapUrl({ profile, nearest: target, from: { key: room.key, storey: room.storey } })
  const count = `${across} of ${measured} measured rooms`
  const finding = `the closest ${name.toLowerCase()} is in another building.`
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        For <strong className="text-foreground">{count}</strong>, {finding} Thicker bands mean more rooms.
      </p>
      <FigureMenu
        build={() =>
          bars(
            `UNBC · Closest ${name.toLowerCase()} in another building · ${profileName[profile]}`,
            'Rooms',
            flows.map(({ from, to }) => `Building ${from} → ${to}`),
            [{ name: 'Rooms', color: printInk, values: flows.map(({ value }) => value) }],
            false,
            `For ${count}, ${finding}`,
            true,
          )
        }
      >
        <FlowDiagram
          flows={flows}
          names={buildingNames}
          colour={colour}
          headings={['From building', 'Rooms', name + ' in']}
          label={({ from, to, value }) => `${roomCount(value)} from ${building(from)} to ${building(to)}`}
          selected={pair.id}
          onSelect={setChoice}
        />
      </FigureMenu>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <div className="min-w-0 space-y-1" aria-live="polite" aria-atomic>
          <p className="text-sm font-medium">
            {roomCount(pair.value)} · {building(pair.from)} → {building(pair.to)}
          </p>
          <p className="text-xs text-muted-foreground">
            {pair.value === 1 ? 'Walk' : 'Longest walk'} from {roomNumber(room) ?? placeName(room)} to{' '}
            {placeName(nearest)} · {metresText(furthest.metres)} · {figureTime(furthest.seconds)}
            {furthest.lifts ? ' · Uses a lift' : null}
            {furthest.unconfirmedLift && ' · Lift landing unconfirmed'}
          </p>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link to={to}>
            <MapPin /> Show walk on map
          </Link>
        </Button>
      </div>
    </div>
  )
}
