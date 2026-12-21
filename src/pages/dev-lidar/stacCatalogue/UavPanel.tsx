import { Crosshair } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ExternalLink } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { DEFAULT_LOCALE } from '@/lib/format'
import { UAV_KIND_LABELS, type UavFlight, type UavKind } from '@/lib/uavImagery/uavCatalogue'
import { nearestFlights } from './catalogueView'

/** Flights listed beside the map: the nearest to its centre. */
const LISTED_FLIGHTS = 6
const KINDS: UavKind[] = ['orthophoto', 'dtm', 'dsm']

/** The UAV imagery section: the layer's switch and the flights nearest the map's centre. */
export function UavPanel({
  flights,
  loading,
  error,
  retry,
  shown,
  onShown,
  centre,
  onGoTo,
}: {
  flights: readonly UavFlight[] | null
  loading: boolean
  error: string
  retry: () => void
  shown: boolean
  onShown: (shown: boolean) => void
  centre: [number, number]
  onGoTo: (flight: UavFlight) => void
}) {
  const nearest = flights ? nearestFlights(flights, centre, LISTED_FLIGHTS) : []
  return (
    <SidebarSection title="UAV imagery" subtitle="New Graph Environment's drone flights of BC streams (CC BY 4.0)">
      <ToggleRow
        active={shown}
        onClick={() => onShown(!shown)}
        label="Show orthophotos and flight outlines"
        description="Read from each flight's cloud-optimised GeoTIFF as the map moves, from zoom 12."
      />
      {loading && !flights && <InlineAlert loading>Reading the UAV catalogue…</InlineAlert>}
      {error && (
        <InlineAlert tone="error">
          {error}{' '}
          <Button size="sm" variant="link" onClick={retry}>
            Try again
          </Button>
        </InlineAlert>
      )}
      {flights && (
        <>
          <p className="text-xs text-muted-foreground">
            {flights.length.toLocaleString(DEFAULT_LOCALE)} flights in BC. Nearest the map's centre:
          </p>
          <ul className="space-y-2 text-xs" aria-label="Nearest UAV flights">
            {nearest.map(({ flight, km }) => (
              <li key={flight.key} className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 font-medium">{flight.title}</span>
                  <Button size="sm" variant="ghost" onClick={() => onGoTo(flight)} aria-label={`Go to ${flight.title}`}>
                    <Crosshair aria-hidden="true" />
                    Go to
                  </Button>
                </div>
                <div className="text-muted-foreground">
                  {flight.date} · {km < 10 ? km.toFixed(1) : Math.round(km)} km
                  {flight.watershedName ? ` · ${flight.watershedName}` : ''}
                </div>
                <div className="flex flex-wrap gap-x-2">
                  {KINDS.map((kind) => {
                    const image = flight.images[kind]
                    return image ? (
                      <ExternalLink key={kind} href={image.href}>
                        {UAV_KIND_LABELS[kind]} ({(image.pixelM * 100).toFixed(0)} cm)
                      </ExternalLink>
                    ) : null
                  })}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </SidebarSection>
  )
}
