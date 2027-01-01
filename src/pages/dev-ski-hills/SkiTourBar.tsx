import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMap } from '@/components/ui/map'
import { MapOverlay } from '@/components/ui/map-panels'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { StyledSelect } from '@/components/ui/styled-select'
import { STOP_MS, type SkiTour } from './tours'

export interface TourPlace {
  tour: SkiTour
  stop: number
  playing: boolean
}

/** A guided tour under way: what is being shown, and its controls. Moving the map by hand pauses it. */
export function SkiTourBar({
  tours,
  place: { tour, stop, playing },
  onChange,
  onClose,
}: {
  tours: readonly SkiTour[]
  place: TourPlace
  onChange: (patch: Partial<TourPlace>) => void
  onClose: () => void
}) {
  const { map } = useMap()
  const change = useRef(onChange)
  useEffect(() => {
    change.current = onChange
  })
  useEffect(() => {
    if (!map) return
    const onMove = (event: { originalEvent?: Event }) => {
      if (event.originalEvent) change.current({ playing: false })
    }
    map.on('movestart', onMove)
    return () => {
      map.off('movestart', onMove)
    }
  }, [map])
  const { title, caption } = tour.stops[stop]
  return (
    <MapOverlay
      position="bottom-center"
      clearChrome
      role="region"
      aria-label="Guided tour"
      data-testid="ski-tour"
      // Above the map's credits, which stay readable.
      className="mb-7 w-[26rem] max-w-[calc(100%-1.5rem)] space-y-2 p-3"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1" aria-live={playing ? 'off' : 'polite'}>
          <p className="truncate text-sm font-semibold">{title}</p>
          <p className="text-xs text-muted-foreground">{caption}</p>
        </div>
        <Button
          size="icon"
          variant="ghost"
          aria-label="End the tour"
          className="-mr-1 -mt-1 shrink-0"
          onClick={onClose}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <PlaybackControls
        frame={stop}
        frameCount={tour.stops.length}
        onFrameChange={(next) => onChange({ stop: next })}
        playing={playing}
        onPlayingChange={(next) => onChange({ playing: next })}
        intervalMs={STOP_MS}
        loop={false}
        label="Tour"
      />
      {tours.length > 1 && (
        <StyledSelect
          aria-label="Choose a tour"
          value={tour.id}
          onChange={(event) => {
            const next = tours.find(({ id }) => id === event.target.value)
            if (next) onChange({ tour: next, stop: 0 })
          }}
        >
          {tours.map(({ id, label, description }) => (
            <option key={id} value={id}>
              {`${label}: ${description.toLowerCase()}`}
            </option>
          ))}
        </StyledSelect>
      )}
    </MapOverlay>
  )
}
