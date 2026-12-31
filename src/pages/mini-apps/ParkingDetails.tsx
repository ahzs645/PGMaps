import { useState } from 'react'
import { Car, Copy, Flag, Footprints, Share2 } from 'lucide-react'
import { CopyButton } from '@/components/ui/copy-button'
import { Button } from '@/components/ui/button'
import { parkingLocation } from '@/lib/mapApps/miniMapParking'
import type { LocatedTrail } from '@/components/map/useTrailCursor'
import type { Place, PlaceRole } from '@/lib/mapApps/loopSuggestion'

export function ParkingDetails({
  row,
  onPlan,
}: {
  row: LocatedTrail
  /** Starts or ends a planned walk here; absent on a map without hiking trails. */
  onPlan?: (role: PlaceRole, place: Place) => void
}) {
  const { name, coordinates, directions, url } = parkingLocation(row)
  const place: Place = { point: row.parking ?? [row.longitude, row.latitude], name }
  const [fallback, setFallback] = useState(false)
  async function share() {
    try {
      await navigator.share({ title: name, text: name, url })
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) setFallback(true)
    }
  }
  return (
    <div className="max-w-[min(16rem,70vw)] space-y-2 pr-4">
      <div>
        <strong className="text-sm">{name}</strong>
        <p className="text-xs text-muted-foreground">{[row.region, coordinates].filter(Boolean).join(' · ')}</p>
      </div>
      <div className="flex flex-col items-start">
        {onPlan && (
          <>
            <Button variant="ghost" size="sm" onClick={() => onPlan('start', place)}>
              <Footprints /> Start a walk here
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onPlan('end', place)}>
              <Flag /> Walk here
            </Button>
          </>
        )}
        <Button variant="ghost" size="sm" asChild>
          <a href={directions} target="_blank" rel="noreferrer">
            <Car /> Driving directions
          </a>
        </Button>
        {typeof navigator.share === 'function' && !fallback ? (
          <Button variant="ghost" size="sm" onClick={share}>
            <Share2 />
            Share
          </Button>
        ) : (
          <Button variant="ghost" size="sm" asChild>
            <CopyButton text={url}>
              <Share2 />
              Copy map link
            </CopyButton>
          </Button>
        )}
        <Button variant="ghost" size="sm" asChild>
          <CopyButton text={coordinates}>
            <Copy />
            Copy location
          </CopyButton>
        </Button>
      </div>
    </div>
  )
}
