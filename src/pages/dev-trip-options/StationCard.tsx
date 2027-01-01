/** What was opened on the network: a station or pier with what is a walk away, or a line with its stations. */
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
import { duration } from '@/lib/tripOptions/format'
import type { TripOptions } from '@/lib/tripOptions/model'
import { nearby, rideLines, tripPlaces, tripStations, type Near } from '@/lib/tripOptions/places'
import { MarkButton } from './Pointing'
import { placeMark } from './marks'
import { plural } from './shared'
import { LineChips, VEHICLE_NAMES } from './WayParts'

const Close = ({ what, onClose }: { what: string; onClose: () => void }) => (
  <Button size="icon-xs" variant="ghost" aria-label={`Close ${what}`} onClick={onClose}>
    <X />
  </Button>
)

export function StationCard({
  trip,
  id,
  onClose,
  onLine,
  onStay,
}: {
  trip: TripOptions
  id: string
  onClose: () => void
  onLine: (name: string) => void
  /** Open a stay among the options of its decision. */
  onStay: (decision: string, option: string) => void
}) {
  const station = tripStations(trip).find((item) => item.id === id)
  if (!station) return null
  const around = nearby(trip, station.place.at)
  const list = (title: string, items: Near[], open?: (item: Near) => ReactNode) =>
    !!items.length && (
      <div>
        <p className="pb-1 font-medium">{title}</p>
        <ul className="-mx-2">
          {items.map((item) => (
            <li key={item.name} className="flex items-center gap-1">
              <MarkButton
                mark={placeMark(item.decision ? `${item.decision}/${item.id}` : item.id, item)}
                className="flex min-w-0 flex-1 justify-between gap-3 px-2 py-1 touch:py-2.5"
              >
                <span className="truncate">{item.name}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">about {duration(item.minutes)}</span>
              </MarkButton>
              {open?.(item)}
            </li>
          ))}
        </ul>
      </div>
    )
  return (
    <SidebarSection
      title={station.place.name}
      subtitle={station.place.kind === 'pier' ? 'Pier' : 'Station'}
      actions={<Close what="station" onClose={onClose} />}
    >
      <div className="space-y-3 text-xs" data-testid="station">
        {station.lines.length ? (
          <LineChips lines={station.lines} onLine={onLine} />
        ) : (
          <p className="text-muted-foreground">No journey of this trip stops here.</p>
        )}
        {list('Stays on foot', around.stays, ({ decision = '', id: option, name }) => (
          <Button size="xs" variant="ghost" aria-label={`Open ${name}`} onClick={() => onStay(decision, option)}>
            Open
          </Button>
        ))}
        {list('Places on foot', around.places)}
        {!around.stays.length && !around.places.length && (
          <p className="text-muted-foreground">No stay or place within a 15 minute walk.</p>
        )}
      </div>
    </SidebarSection>
  )
}

/** A line by itself: where this trip gets on and off it. */
export function LineCard({
  trip,
  name,
  onClose,
  onStation,
}: {
  trip: TripOptions
  name: string
  onClose: () => void
  onStation: (id: string) => void
}) {
  const line = rideLines(trip).find((item) => item.name === name)
  if (!line) return null
  const places = tripPlaces(trip)
  return (
    <SidebarSection
      title={
        <span className="flex items-center gap-2">
          <span
            className="size-3 rounded-full bg-muted-foreground"
            style={{ backgroundColor: line.colour }}
            aria-hidden
          />
          {name}
        </span>
      }
      subtitle={[line.vehicle && VEHICLE_NAMES[line.vehicle], `${plural(line.stops.length, 'stop')} of this trip`]
        .filter(Boolean)
        .join(' · ')}
      actions={<Close what="line" onClose={onClose} />}
    >
      <ol className="-mx-2 text-xs" data-testid="line">
        {line.stops.map((id) => (
          <li key={id}>
            <button
              type="button"
              className="w-full rounded-md px-2 py-1.5 text-left hover:bg-muted"
              onClick={() => onStation(id)}
            >
              {places[id].name}
            </button>
          </li>
        ))}
      </ol>
    </SidebarSection>
  )
}
