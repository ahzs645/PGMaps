import { useMemo } from 'react'
import { useMap } from '@/components/ui/map'
import { MapHandoffNote, MapRasterHandoff, useMapLayerHandoff } from '@/components/ui/map-raster-handoff'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { InlineAlert } from '@/components/ui/map-panels'
import { fetchForCache, useTilePrefetch } from '@/components/ui/map-tile-prefetch'
import { GEOMET_CREDIT, legendUrl, tileTemplate } from '@/lib/weather/geomet'
import { SMOKE_LAYER } from './state/air'
import { localHour } from './time'

/** GeoMet's own PM2.5 colours in µg/m³, the closest of its styles to the station classes' range. */
const STYLE = 'PM2.5_0to100ugm3_Dis'
const TILE = 512
const tiles = (time: string) => tileTemplate(SMOKE_LAYER, { time, style: STYLE, size: TILE })

/**
 * ECCC's surface PM2.5 forecast under the stations, one hour at a time. A new hour loads behind the one
 * on show and replaces it in one frame (the shared hand-off), and the next and previous hours are warmed.
 */
export function SmokeRaster({ times, frame, layerOrder }: { times: string[]; frame: number; layerOrder: number }) {
  const { map, isLoaded } = useMap()
  const time = times[frame] ?? null
  const handoff = useMapLayerHandoff('gov-air-smoke', time ? { key: time, value: time } : null)
  const neighbours = useMemo(
    () => [times[frame + 1], times[frame - 1]].filter((t): t is string => !!t).map(tiles),
    [times, frame],
  )
  useTilePrefetch(isLoaded ? map : null, { templates: neighbours, tileSize: TILE, maxTiles: 16, load: fetchForCache })
  return (
    <>
      <MapRasterHandoff
        handoff={handoff}
        opacity={0.6}
        layer={(value) => ({
          tiles: [tiles(value)],
          tileSize: TILE,
          attribution: GEOMET_CREDIT,
          fadeDuration: 0,
          layerOrder,
        })}
      />
      <MapHandoffNote handoff={handoff}>
        Loading the next forecast hour. The map still shows the previous one.
      </MapHandoffNote>
    </>
  )
}

export function SmokeControls({
  times,
  frame,
  onFrame,
  playing,
  onPlaying,
  error,
}: {
  times: string[]
  frame: number
  onFrame: (frame: number) => void
  playing: boolean
  onPlaying: (playing: boolean) => void
  error: string
}) {
  const time = times[frame]
  return (
    <div
      className="pointer-events-auto ml-auto max-h-[60%] w-full max-w-[22rem] shrink-0 space-y-1.5 overflow-y-auto rounded-md border bg-background/95 p-2 text-xs shadow-sm first:max-h-full [@container(min-width:37rem)]:max-h-full"
      aria-label="Smoke forecast"
    >
      <p className="font-medium">
        PM2.5 forecast, smoke included <span className="font-normal text-muted-foreground">· ECCC RAQDPS</span>
      </p>
      {error ? (
        <InlineAlert tone="warning">{error}</InlineAlert>
      ) : times.length ? (
        <>
          <PlaybackControls
            frame={frame}
            frameCount={times.length}
            onFrameChange={onFrame}
            playing={playing}
            onPlayingChange={onPlaying}
            intervalMs={900}
            frameLabel={time ? localHour(Date.parse(time)) : ''}
            label="Smoke forecast hour"
          />
          <details>
            <summary className="cursor-pointer text-muted-foreground">Forecast colours (µg/m³)</summary>
            {/* GeoMet draws the scale of its own style, as the weather page shows its layers'. */}
            <img
              src={legendUrl(SMOKE_LAYER, STYLE)}
              alt="GeoMet legend for the PM2.5 forecast, 1 to over 100 micrograms per cubic metre"
              className="mt-1 max-h-48"
              loading="lazy"
            />
          </details>
        </>
      ) : (
        <p className="text-muted-foreground">Reading the forecast hours…</p>
      )}
    </div>
  )
}
