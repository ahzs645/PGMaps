/**
 * The forecast raster on Field's live map: GeoMet's GetMap tiles for the field, model and valid time chosen in the
 * Layers sheet, drawn by MapLibre Native from the same `{bbox-epsg-3857}` template the web page uses.
 *
 * A change of time, model or field hands over without a blank (the toolkit's rule, `map-layer-handoff.ts`): the
 * layer on show stays while the next one loads in the other slot, and the two swap once the map has rendered the
 * new tiles, or after `LAYER_HANDOFF_TIME_LIMIT_MS`. While the next field's times are still being read, the last
 * request stays on show. Turning the forecast off hides the layer in place and opacity changes its paint, so
 * neither drops a tile.
 *
 * Both slots go under the basemap's first label layer (`useLabelAnchor`), as on the web, so place names stay
 * readable over a field drawn at 100%. A new basemap moves the slots under its own labels; they stay mounted.
 */
import { Layer, RasterSource } from '@maplibre/maplibre-react-native'
import { useEffect, useState } from 'react'
import {
  EMPTY_HANDOFF,
  handoffEntries,
  handoffLayerId,
  LAYER_HANDOFF_TIME_LIMIT_MS,
  promoteHandoff,
  requestHandoff,
  type LayerHandoff,
} from '@pgmaps/geo-toolkit/map/map-layer-handoff'
import {
  FORECAST_CREDIT,
  FORECAST_TILE_SIZE,
  forecastRequestKey,
  forecastRequestTiles,
  forecastSource,
  type ForecastRequest,
} from '@/lib/weather/forecastLayers'
import { useLabelAnchor } from '../maps/labelAnchor'
import { choiceModel, choiceOpacity, shownTime } from './forecastChoice'
import { onMapRendered } from './mapRendered'
import { useForecastChoice, useForecastTimes, useMinuteClock } from './useForecast'

const ID = 'weather-forecast'
/**
 * The loading layer's opacity. MapLibre Native leaves a raster layer at opacity 0 out of rendering, and with it
 * its tiles (its render layer has no pass), so the incoming layer loads at 1%, which cannot be seen.
 * Believed from MapLibre Native's source; not yet checked on a phone.
 */
const LOADING_OPACITY = 0.01
/** A "fully rendered" report sooner than this after the incoming layer mounted can be from before its tiles. */
const MIN_LOADING_MS = 250

/** `basemap`: the map's style (a URL or an object), whose labels the forecast goes under. */
export function ForecastLayer({ basemap }: { basemap: string | object }) {
  const beforeId = useLabelAnchor(basemap)
  const choice = useForecastChoice()
  const model = choiceModel(choice)
  const source = forecastSource(choice.layer, model)
  const times = useForecastTimes(source, choice.on)
  const now = useMinuteClock(choice.on && choice.time === null)
  const time = source && times.layer === source.layer ? shownTime(times.times, choice, now) : null
  // Pinned to the run the times were read from (`forecastTileUrl`), so the tiles match the label.
  const fresh: ForecastRequest | null = source && time ? { layer: choice.layer, model, time, run: times.run } : null
  // Held while the next field's or model's times are read: the request never goes null for a moment.
  const [held, setHeld] = useState<ForecastRequest | null>(null)
  if (fresh && (!held || forecastRequestKey(fresh) !== forecastRequestKey(held))) setHeld(fresh)
  const request = fresh ?? held

  const [handoff, setHandoff] = useState<LayerHandoff<ForecastRequest>>(EMPTY_HANDOFF)
  const requested = request ? { key: forecastRequestKey(request), value: request } : null
  // Off keeps the layer as it stands (hidden in place), so turning it back on draws at once.
  const next = choice.on && requested ? requestHandoff(handoff, requested.key, requested.value) : handoff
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

  const opacity = choiceOpacity(choice)
  const visibility = choice.on ? 'visible' : 'none'
  return (
    <>
      {handoffEntries(handoff, requested).map((entry) => {
        const id = handoffLayerId(ID, entry.slot)
        const tiles = forecastRequestTiles(entry.value)
        if (!tiles) return null
        return (
          // Keyed by the request: a slot taking a new time is a new source, never new tiles on a live one.
          <RasterSource
            key={entry.key}
            id={id}
            tiles={[tiles]}
            tileSize={FORECAST_TILE_SIZE}
            attribution={FORECAST_CREDIT}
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
