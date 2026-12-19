import { useEffect, useRef } from 'react'
import { useDismissLayer } from '@/components/ui/dismiss-layer'
import { MapPopup, useMap } from '@/components/ui/map'
import { KeyValueRows } from '@/components/ui/map-panels'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { MapPopupFit } from '@/components/ui/map-popup-fit'
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import type { Cell, Tree } from './inventory'
import type { Candidate } from './recovery'
import { fmt } from './Results'

export interface ReviewPoint {
  point: Candidate | Tree
  cell: Cell
  count: number
}

export function ReviewPopup({ point, cell, count, clear }: ReviewPoint & { clear: () => void }) {
  const [longitude, latitude] = albersToLngLat(...point.xy)
  const candidate = 'evidence' in point ? point : null
  const { map, isLoaded } = useMap()
  const layer = useRef<HTMLDivElement>(null)
  // The map handles clicks outside the card. A pointer press may just start a pan.
  useDismissLayer({ open: true, layer, outside: false, onDismiss: clear })
  useEffect(() => {
    if (!map || !isLoaded) return
    // A table pick can be outside the current viewport. Leave an in-view crown in place.
    const reveal = () => {
      const { x, y } = map.project([longitude, latitude])
      const { clientWidth, clientHeight } = map.getContainer()
      if (x < 10 || y < 10 || x > clientWidth - 10 || y > clientHeight - 10)
        map.panTo([longitude, latitude], { duration: 0 })
    }
    reveal()
    map.on('resize', reveal)
    return () => {
      map.off('resize', reveal)
    }
  }, [map, isLoaded, longitude, latitude])

  return (
    <MapPopup longitude={longitude} latitude={latitude} closeOnClick={false} focusAfterOpen={false} className="w-64">
      <MapPopupFit>
        <div ref={layer} role="region" aria-label="Selected crown" aria-live="polite">
          <MapPopupCard
            title={point.key + ' · ' + cell.id}
            subtitle={(candidate?.evidence ?? 'Original crown') + ' · ' + fmt(point.h) + ' m · unverified'}
            onClose={clear}
            closeLabel="Clear selection"
          >
            {candidate && (
              <p>
                {candidate.evidence === 'Shoulder'
                  ? candidate.support + ' lower neighbours in the 1 m canopy grid'
                  : candidate.support + ' supporting half-metre pixels · ' + candidate.above + ' with a higher layer'}
              </p>
            )}
            <p className="tabular-nums">
              {fmt(latitude, 6)}° N, {fmt(-longitude, 6)}° W
            </p>
            <div className="border-t pt-2">
              <KeyValueRows
                variant="grid"
                rows={[
                  { key: 'original', label: 'Original crowns', value: cell.trees.length },
                  { key: 'review', label: 'To review', value: count },
                  { key: 'hybrid', label: 'Hybrid stems', value: fmt(cell.summary?.values.stems, 1) },
                ]}
              />
            </div>
          </MapPopupCard>
        </div>
      </MapPopupFit>
    </MapPopup>
  )
}
