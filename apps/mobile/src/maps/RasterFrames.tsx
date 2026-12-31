import { Layer, RasterSource } from '@maplibre/maplibre-react-native'
import { useEffect, useMemo, useState } from 'react'
import {
  EMPTY_HANDOFF,
  handoffEntries,
  handoffLayerId,
  LAYER_HANDOFF_TIME_LIMIT_MS,
  promoteHandoff,
  requestHandoff,
  type LayerHandoff,
} from '@pgmaps/geo-toolkit/map/map-layer-handoff'
import { onMapRendered } from '../weather/mapRendered'
/**
 * The loading layer's opacity. MapLibre Native leaves a raster layer at opacity 0 out of rendering, and with it
 * its tiles (its render layer has no pass), so the incoming layer loads at 1%, which cannot be seen.
 * Believed from MapLibre Native's source; not yet checked on a phone.
 */
const LOADING_OPACITY = 0.01
/** A "fully rendered" report sooner than this after the incoming layer mounted can be from before its tiles. */
const MIN_LOADING_MS = 250

/** The weather forecast and dated imagery share the same two-slot native layer. */
export function useRasterFrames<T>(enabled: boolean, requested: { key: string; value: T } | null) {
  const [handoff, setHandoff] = useState<LayerHandoff<T>>(EMPTY_HANDOFF)
  // Off keeps the layer as it stands (hidden in place), so turning it back on draws at once.
  const next = enabled && requested ? requestHandoff(handoff, requested.key, requested.value) : handoff
  if (next !== handoff) setHandoff(next)

  const incoming = handoff.incoming?.key
  useEffect(() => {
    if (!incoming) return
    const mounted = Date.now()
    const promote = () => setHandoff((state) => promoteHandoff(state, incoming))
    const timer = setTimeout(promote, LAYER_HANDOFF_TIME_LIMIT_MS)
    const stop = onMapRendered(() => {
      if (Date.now() - mounted >= MIN_LOADING_MS) promote()
    })
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [incoming])

  return useMemo(() => handoffEntries(handoff, requested), [handoff, requested])
}

export function RasterFrames<T>({
  name,
  enabled,
  frames,
  template,
  opacity,
  beforeId,
  tileSize,
  maxZoom,
  attribution,
}: {
  name: string
  enabled: boolean
  frames: ReturnType<typeof useRasterFrames<T>>
  template: (value: T) => string | null | undefined
  opacity: number
  beforeId?: string
  tileSize: number
  maxZoom?: number
  attribution: string
}) {
  const visibility = enabled ? 'visible' : 'none'
  return (
    <>
      {frames.map((entry) => {
        const id = handoffLayerId(name, entry.slot)
        const tiles = template(entry.value)
        if (!tiles) return null
        return (
          // Keyed by the request: a slot taking a new time is a new source, never new tiles on a live one.
          <RasterSource
            key={entry.key}
            id={id}
            tiles={[tiles]}
            tileSize={tileSize}
            maxzoom={maxZoom}
            attribution={attribution}
          >
            <Layer
              id={id + '-raster'}
              type="raster"
              beforeId={beforeId}
              layout={{ visibility }}
              paint={{
                'raster-opacity': entry.role === 'shown' ? opacity : LOADING_OPACITY,
                'raster-fade-duration': 0,
                'raster-resampling': 'nearest',
              }}
            />
          </RasterSource>
        )
      })}
    </>
  )
}
