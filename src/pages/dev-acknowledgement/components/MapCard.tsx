import { MapPin } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { BuilderLocation } from '../builder'
import type { ConsultationAreas } from '../consultationAreas'
import { LocationMap, type Coordinate } from './LocationMap'

/** The places on a map, and a pin for a place no search finds. A tap does nothing until a pin is asked for. */
export function MapCard({
  locations,
  activeId,
  consultation,
  replacing,
  onSelect,
  onPlace,
  className,
}: {
  locations: BuilderLocation[]
  activeId: string | null
  consultation: ConsultationAreas | null
  /** The pin moves the selected place instead of adding one. */
  replacing: boolean
  onSelect: (id: string) => void
  onPlace: (point: Coordinate) => void
  className?: string
}) {
  const [placing, setPlacing] = useState(false)
  const [pending, setPending] = useState<Coordinate | null>(null)
  const pick = useCallback((point: Coordinate) => setPending(point), [])
  const place = (on: boolean) => {
    setPlacing(on)
    setPending(null)
  }
  return (
    <section aria-label="Map" className={cn('min-w-0 overflow-hidden rounded-md border bg-card', className)}>
      <div className="flex flex-wrap items-center gap-2 border-b p-2">
        {placing ? (
          <>
            <p role="status" className="min-w-0 flex-1 px-1 text-xs">
              {pending
                ? `${pending.latitude.toFixed(5)}, ${pending.longitude.toFixed(5)}`
                : 'Click the map where the place is.'}
            </p>
            <Button
              size="sm"
              touchSize="lg"
              disabled={!pending}
              onClick={() => {
                if (pending) onPlace(pending)
                place(false)
              }}
            >
              Use this point
            </Button>
            <Button variant="outline" size="sm" touchSize="lg" onClick={() => place(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <Button variant="outline" size="sm" touchSize="lg" onClick={() => place(true)}>
            <MapPin aria-hidden="true" />
            {replacing ? 'Move the pin' : 'Place a pin'}
          </Button>
        )}
      </div>
      <div className="relative h-72">
        <LocationMap
          locations={locations}
          activeId={activeId}
          onSelect={onSelect}
          armed={placing}
          pending={pending}
          onPick={pick}
          consultation={consultation}
        />
      </div>
      {locations.length > 0 && (
        <p className="border-t px-3 py-1.5 text-xs text-muted-foreground">
          Lines are municipal and regional district limits, not a Nation’s territory.
        </p>
      )}
    </section>
  )
}
