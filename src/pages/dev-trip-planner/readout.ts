/** What a layer says at the pointer, asked of whoever publishes it. */
import type { MapCursorPlace } from '@pgmaps/geo-toolkit/map/map-cursor-readout'
import { GEOMET_WMS } from '@/lib/weather/geomet'
import type { TripLayer } from './catalogue'
import { auroraAt, loadAurora, type AuroraGrid } from './loaders'
import type { LayerHours } from './TripMapLayers'

/** GeoMet's value at a point and hour. */
export function geometValueUrl(
  layer: string,
  lng: number,
  lat: number,
  hours: Pick<LayerHours, 'time' | 'run'>,
): string {
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetFeatureInfo',
    LAYERS: layer,
    QUERY_LAYERS: layer,
    STYLES: '',
    CRS: 'EPSG:4326',
    BBOX: [lat - 0.05, lng - 0.05, lat + 0.05, lng + 0.05].map((v) => v.toFixed(4)).join(','),
    WIDTH: '11',
    HEIGHT: '11',
    I: '5',
    J: '5',
    INFO_FORMAT: 'application/json',
    ...(hours.time ? { TIME: hours.time } : {}),
    ...(hours.run ? { DIM_REFERENCE_TIME: hours.run } : {}),
  })
  return `${GEOMET_WMS}?${params}`
}

interface Answer {
  features?: { properties?: Record<string, unknown> }[]
}

let aurora: { read: Promise<AuroraGrid>; at: number } | undefined

export async function readLayer(
  layer: TripLayer,
  { hours, choice }: { hours: LayerHours; choice: string },
  { lng, lat, map, point }: MapCursorPlace,
  signal: AbortSignal,
): Promise<string | null> {
  const { draw } = layer
  const ask = async (url: string) => {
    const answer = await fetch(url, { signal })
    return answer.ok ? ((await answer.json()) as Answer).features?.[0]?.properties : undefined
  }
  if (draw.kind === 'features') {
    const around = 5
    const found = map
      .queryRenderedFeatures([
        [point.x - around, point.y - around],
        [point.x + around, point.y + around],
      ])
      .find((feature) => feature.properties.tripLayer === layer.id)
    return found ? draw.say(found.properties) : null
  }
  if (draw.kind === 'aurora') {
    if (!aurora || Date.now() - aurora.at > 5 * 60_000) aurora = { read: loadAurora(), at: Date.now() }
    return draw.say(auroraAt(await aurora.read, lng, lat))
  }
  if (draw.kind === 'timed') {
    if (!hours.time) return null
    const value = Number((await ask(geometValueUrl(draw.layer, lng, lat, hours)))?.value ?? NaN)
    return Number.isFinite(value) ? draw.say(value) : null
  }
  if (!draw.ask || !draw.say || map.getZoom() < draw.minZoom) return null
  const row = await ask(draw.ask([lng, lat], map.getZoom(), choice))
  return row ? draw.say(row) : null
}
