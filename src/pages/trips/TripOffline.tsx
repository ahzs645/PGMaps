/** Keeping a trip's own map in this browser, so the page works with no network (docs/library-and-sharing.md, **Trips**). */
import { CloudDownload, Check, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ToggleRow } from '@/components/ui/toggle-row'
import { ONLINE_STYLE_CREDIT } from '@/lib/fieldNotes/streetStyle'
import { formatBytes } from '@/lib/format'
import type { Trip } from '@/lib/trips/model'
import { streetsSize, stopsWithoutStreets, tripPoints, type useTripStreets } from '@/lib/trips/web/useTripStreets'

export function TripOffline({
  trip,
  offline,
  online,
  showSaved,
  onShowSaved,
}: {
  trip: Trip
  offline: ReturnType<typeof useTripStreets>
  online: boolean
  showSaved: boolean
  onShowSaved: (show: boolean) => void
}) {
  const { streets, progress, busy, error } = offline
  const placed = tripPoints(trip).length
  const missing = streets ? stopsWithoutStreets(trip, streets) : 0
  return (
    <SidebarSection title="Offline">
      <div className="space-y-2 text-xs" data-testid="trip-offline">
        {progress ? (
          <div className="flex items-center gap-2">
            <p role="status" className="flex-1">
              Saving the map · {progress.done} of {progress.total} tiles
            </p>
            <Button size="xs" variant="outline" onClick={offline.cancel}>
              Cancel
            </Button>
          </div>
        ) : streets ? (
          <>
            <div className="flex items-center gap-2">
              <Check aria-hidden className="size-4 shrink-0 text-primary" />
              <p className="flex-1">Ready to use offline · {formatBytes(streetsSize(streets))}</p>
              <ConfirmRemoveButton
                label="Remove the offline map"
                question="Remove this trip’s offline map?"
                detail="The trip itself stays."
                onConfirm={() => void offline.remove(trip.id)}
              />
            </div>
            {missing > 0 && (
              <Button
                size="xs"
                variant="outline"
                disabled={!online || busy}
                onClick={() => void offline.download(trip)}
              >
                <RefreshCw /> Update for {missing} new {missing === 1 ? 'place' : 'places'}
              </Button>
            )}
            {online && (
              <ToggleRow label="Show the offline map now" active={showSaved} onClick={() => onShowSaved(!showSaved)} />
            )}
          </>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={!online || !placed || busy || streets === undefined}
            onClick={() => void offline.download(trip)}
          >
            <CloudDownload /> Save for offline
          </Button>
        )}
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        <p className="text-2xs leading-4 text-muted-foreground">
          {!placed
            ? 'Place a stop on the map first.'
            : streets
              ? 'With no connection, open this same page: your trip, its notes and ticks work, on streets saved round each stop.'
              : `Keeps the streets round each stop in this browser, up to 40 MB. ${ONLINE_STYLE_CREDIT}.`}
        </p>
      </div>
    </SidebarSection>
  )
}
