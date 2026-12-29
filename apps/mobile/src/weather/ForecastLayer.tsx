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
import { useState } from 'react'
import { RasterFrames, useRasterFrames } from '../maps/RasterFrames'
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
import { useForecastChoice, useForecastTimes, useMinuteClock } from './useForecast'

const ID = 'weather-forecast'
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

  const frames = useRasterFrames(choice.on, request ? { key: forecastRequestKey(request), value: request } : null)
  return (
    <RasterFrames
      name={ID}
      enabled={choice.on}
      frames={frames}
      template={forecastRequestTiles}
      opacity={choiceOpacity(choice)}
      beforeId={beforeId}
      tileSize={FORECAST_TILE_SIZE}
      attribution={FORECAST_CREDIT}
    />
  )
}
