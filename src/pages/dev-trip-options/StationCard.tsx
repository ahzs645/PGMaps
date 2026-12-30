/** One station or pier: the lines used there, and the stays and places a walk away. */
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
import { duration } from '@/lib/tripOptions/format'
import type { TripOptions } from '@/lib/tripOptions/model'
import { nearby, tripStations } from '@/lib/tripOptions/places'
import { LineChips } from './WayParts'

export function StationCard({ trip, id, onClose }: { trip: TripOptions; id: string; onClose: () => void }) {
  const station = tripStations(trip).find((item) => item.id === id)
  if (!station) return null
  const around = nearby(trip, station.place.at)
  const list = (title: string, items: { name: string; minutes: number }[]) =>
    !!items.length && (
      <div className="space-y-1">
        <p className="font-medium">{title}</p>
        <ul className="space-y-0.5">
          {items.map(({ name, minutes }) => (
            <li key={name} className="flex justify-between gap-3 text-muted-foreground">
              <span className="truncate">{name}</span>
              <span className="shrink-0 tabular-nums">about {duration(minutes)}</span>
            </li>
          ))}
        </ul>
      </div>
    )
  return (
    <SidebarSection
      title={station.place.name}
      subtitle={station.place.kind === 'pier' ? 'Pier' : 'Station'}
      actions={
        <Button size="icon-xs" variant="ghost" aria-label="Close station" onClick={onClose}>
          <X />
        </Button>
      }
    >
      <div className="space-y-3 text-xs" data-testid="station">
        {station.lines.length ? (
          <LineChips lines={station.lines} />
        ) : (
          <p className="text-muted-foreground">No journey of this trip stops here.</p>
        )}
        {list('Stays on foot', around.stays)}
        {list('Places on foot', around.places)}
        {!around.stays.length && !around.places.length && (
          <p className="text-muted-foreground">No stay or place within a 15 minute walk.</p>
        )}
      </div>
    </SidebarSection>
  )
}
