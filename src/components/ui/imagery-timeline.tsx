import { useEffect, useMemo, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { X } from 'lucide-react'
import { MapTimeline } from '@pgmaps/geo-toolkit/ui/map-timeline'
import { Button } from '@/components/ui/button'
import { ensureImageryProtocol } from '@/components/ui/imagery-protocols'
import { InlineAlert } from '@/components/ui/map-panels'
import { MapRasterHandoff, useMapLayerHandoff, type MapLayerHandoff } from '@/components/ui/map-raster-handoff'
import { MAX_FRAME_LAYERS, type ImageryFeed, type ImageryFrame, type ImageryTileLayer } from '@/lib/imageryFeeds/feed'
import { captureText, imageryPlace, useImageryTimelineAt, type PlaceState } from '@/lib/imageryFeeds/timeline'
export {
  IMAGERY_CAPTURE_DELAY_MS,
  IMAGERY_CAPTURE_CACHE_SIZE,
  IMAGERY_PLACE_CACHE_SIZE,
  type ImageryTimelineCapture,
} from '@/lib/imageryFeeds/timeline'
import { cn } from '@/lib/utils'

/**
 * A dated imagery timeline for any feed (`src/lib/imageryFeeds/feed.ts`): the strip along the map's
 * bottom (`ImageryTimeline`), the state behind it (`useImageryTimeline`) and the frame's tile layers
 * (`useImageryFrameHandoffs`, `ImageryFrameLayers`), which hand a new date over without blanking the
 * map. The road designer's Wayback timeline and the outdoors planner's dated imagery are its users.
 * Guide: `docs/imagery-feeds.md`.
 */

/** The map centre, read once the map stops moving, at the zoom the feed is drawn at there. */
function usePlace(feed: ImageryFeed, map: MapLibreMap | null, active: boolean): PlaceState | null {
  const [place, setPlace] = useState<PlaceState | null>(null)
  useEffect(() => {
    if (!map || !active) return
    const settle = () => {
      if (map.isMoving()) return
      const centre = map.getCenter()
      const next = imageryPlace(feed, centre.lng, centre.lat, map.getZoom())
      setPlace((previous) =>
        previous?.key === next.key &&
        previous.lon === next.lon &&
        previous.lat === next.lat &&
        previous.zoom === next.zoom
          ? previous
          : next,
      )
    }
    settle()
    map.on('moveend', settle)
    return () => {
      map.off('moveend', settle)
    }
  }, [feed, map, active])
  return active && map ? place : null
}

export function useImageryTimeline<S>(
  feed: ImageryFeed<S>,
  active: boolean,
  map: MapLibreMap | null,
  fetcher: typeof fetch = fetch,
) {
  ensureImageryProtocol(feed.tileProtocol)
  const place = usePlace(feed, map, active)
  return useImageryTimelineAt(feed, active, place, fetcher)
}

export type ImageryTimelineState = ReturnType<typeof useImageryTimeline>

// ---------------------------------------------------------------------------
// The frame on the map

/**
 * One hand-off for each tile layer a frame may stack (`MAX_FRAME_LAYERS`), so a new date loads
 * behind the one shown and swaps in one frame. Slot 0's layer id is `id`; slot n's is `${id}-n`
 * (and each hand-off alternates with its `-handoff` id). Call it where a shown layer's id is needed,
 * such as to keep the imagery in its place in the stack; render the layers with `ImageryFrameLayers`.
 */
export function useImageryFrameHandoffs(id: string, frame: ImageryFrame | null | undefined) {
  const request = (slot: number) => {
    const layer = frame?.layers[slot]
    return frame && layer ? { key: frame.id, value: layer } : null
  }
  // A fixed number of calls, so hooks run in the same order whatever the feed.
  const slots = [
    useMapLayerHandoff(id, request(0)),
    useMapLayerHandoff(`${id}-1`, request(1)),
    useMapLayerHandoff(`${id}-2`, request(2)),
    useMapLayerHandoff(`${id}-3`, request(3)),
  ] satisfies MapLayerHandoff<ImageryTileLayer>[]
  if (slots.length !== MAX_FRAME_LAYERS) throw new Error('One hand-off a frame layer slot.')
  return slots
}

export type ImageryFrameHandoffs = ReturnType<typeof useImageryFrameHandoffs>

/** The frame's tile layers, each in its own hand-off, bottom first, all under `beforeId`. */
export function ImageryFrameLayers({
  handoffs,
  beforeId,
  fadeDuration = 0,
}: {
  handoffs: ImageryFrameHandoffs
  beforeId?: string
  fadeDuration?: number
}) {
  return (
    <>
      {handoffs.map((handoff, slot) => (
        <MapRasterHandoff
          key={slot}
          handoff={handoff}
          layer={(layer) => ({
            tiles: [layer.tiles],
            tileSize: layer.tileSize ?? 256,
            minZoom: layer.minZoom,
            maxZoom: layer.maxZoom,
            attribution: layer.attribution,
            beforeId,
            fadeDuration,
          })}
        />
      ))}
    </>
  )
}

// ---------------------------------------------------------------------------
// The strip

function TimelineSummary({ timeline, testId }: { timeline: ImageryTimelineState; testId: string }) {
  const captured = captureText(timeline.capture)
  const pill =
    'ml-2 inline-flex rounded border px-1.5 align-baseline text-2xs tabular-nums transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none'
  return (
    <>
      {timeline.period && (
        <button
          type="button"
          className={cn(pill, 'ml-0 mr-2 border-primary/40 bg-primary/10 text-foreground')}
          title={`Back from ${timeline.period} to the whole timeline`}
          onClick={timeline.closePeriod}
          data-testid={`${testId}-year`}
        >
          {timeline.feed.period === 'year' ? '‹ All years' : '‹ All months'}
        </button>
      )}
      {captured && (
        <span
          title={captured.detail || undefined}
          className={cn(captured.reading && 'opacity-60')}
          data-testid={`${testId}-captured`}
        >
          {captured.text}
        </span>
      )}
      {timeline.changeCount ? (
        <button
          type="button"
          role="switch"
          aria-checked={timeline.localOnly}
          aria-label={timeline.feed.changesLabel ?? 'Only dates that change this spot'}
          title={timeline.feed.changesHint}
          className={cn(pill, timeline.localOnly && 'border-primary/40 bg-primary/10 text-foreground')}
          onClick={() => timeline.setLocalOnly(!timeline.localOnly)}
          data-testid={`${testId}-count`}
        >
          {timeline.localOnly ? `${timeline.changeCount} of ${timeline.frameCount}` : `All ${timeline.frameCount}`}
        </button>
      ) : null}
      {timeline.localError ? (
        <button
          type="button"
          className={pill}
          title={`Could not check this spot: ${timeline.localError}`}
          onClick={timeline.retryLocal}
        >
          Retry check
        </button>
      ) : timeline.localChecking ? (
        <span className="ml-2" aria-live="polite">
          Checking this spot…
        </span>
      ) : null}
    </>
  )
}

/**
 * The strip along the bottom of the map: the feed's dates, by default only the ones that change the
 * picture at the map centre when the feed can say, and what the shown date captured there. The
 * map's own bottom chrome stacks above it (`--map-timeline-height`). `testId` prefixes the strip's
 * test ids (`-count`, `-captured`, `-year`).
 */
export function ImageryTimeline({
  timeline,
  onClose,
  label = 'Historical imagery timeline',
  testId = 'imagery-timeline',
}: {
  timeline: ImageryTimelineState
  onClose: () => void
  /** The region's accessible name. */
  label?: string
  testId?: string
}) {
  const { feed } = timeline
  const speeds = useMemo(() => [{ intervalMs: feed.playbackMs, label: '1×' }], [feed.playbackMs])
  if (!timeline.frame)
    return (
      <section
        data-map-export-ignore
        aria-label={label}
        className="absolute inset-x-2.5 bottom-2.5 z-30 flex items-center gap-2 rounded-xl border bg-background/95 p-2 text-xs shadow-xl"
      >
        <InlineAlert tone={timeline.error ? 'error' : 'info'} loading={!timeline.error} className="min-w-0 flex-1">
          {timeline.error || feed.loadingText}
        </InlineAlert>
        {timeline.error && (
          <Button size="sm" variant="outline" onClick={timeline.retry}>
            {feed.retryLabel}
          </Button>
        )}
        <Button size="icon-2xs" variant="ghost" aria-label="Close timeline" onClick={onClose}>
          <X />
        </Button>
      </section>
    )
  return (
    // `contents`: the timeline places itself on the map and publishes its height to the map's corners.
    <section data-map-export-ignore aria-label={label} className="contents">
      <MapTimeline
        placement="map-overlay"
        label={feed.dateMeaning}
        summary={<TimelineSummary timeline={timeline} testId={testId} />}
        buckets={timeline.buckets}
        value={timeline.index}
        onValueChange={timeline.setIndex}
        speeds={speeds}
        loop={false}
        onClose={onClose}
        onTickSelect={timeline.selectTick}
        tickSelectLabel={(bucket) => (timeline.period ? `Show ${bucket.label}` : `Show ${bucket.tickLabel}`)}
        // All the way across, however few dates there are.
        className="max-w-none"
      />
    </section>
  )
}
