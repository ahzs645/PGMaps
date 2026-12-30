import { haversineKm } from '@/lib/geo'
import type { Earthquake } from './earthquakes'
import { features, number, officialLink, text, timestamp, type Props } from './records'
import { readJson } from './transport'

export function distances(events: Earthquake[], focus: Earthquake) {
  const [lon, lat] = focus.geometry.coordinates
  return events
    .filter((event) => event.eventId !== focus.eventId)
    .map((event) => {
      const [x, y] = event.geometry.coordinates
      return { event, distance: haversineKm(lat, lon, y, x) }
    })
    .sort((a, b) => a.distance - b.distance)
}

export const PLATE_URL = 'https://raw.githubusercontent.com/fraxen/tectonicplates/master/GeoJSON/PB2002_boundaries.json'
export const PLATE_CREDIT = 'PB2002 · P. Bird, H. Ahlenius / Nordpil (ODC-By 1.0)'

type Segment = GeoJSON.LineString | GeoJSON.MultiLineString
export type Linework = GeoJSON.FeatureCollection<Segment, { label: string; color: string }>
export function readLines(input: unknown, kind: 'plates' | 'mmi'): Linework {
  const data: Linework = { type: 'FeatureCollection', features: [] }
  for (const { geometry, properties: p } of features(input)) {
    if (geometry.type !== 'LineString' && geometry.type !== 'MultiLineString') continue
    if (kind === 'plates') {
      const label = text(p.Name).replace(/[/\\]/g, '-')
      if (!/^[A-Z]{2}-[A-Z]{2}$/.test(label)) continue
      data.features.push({ type: 'Feature', geometry, properties: { label, color: '#f3c083' } })
    } else {
      const level = number(p.value),
        color = text(p.color)
      if (level === undefined || level < 1 || level > 12 || text(p.units).toLowerCase() !== 'mmi') continue
      data.features.push({
        type: 'Feature',
        geometry,
        properties: { label: level + ' MMI', color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#f3e9b0' },
      })
    }
  }
  return data
}

interface Product {
  status: string
  updateTime: number
  properties: Props
  contents: Record<string, Props>
}

export function parseShaking(detail: Props, eventId: string) {
  if (detail.id !== eventId) throw new Error('Unexpected USGS event')
  const properties = detail.properties as Props
  const products = properties.products as Record<string, Product[]>
  const shake = products?.shakemap?.find((p) => p.status !== 'DELETE')
  const product = shake?.properties
  const url = officialLink(shake?.contents?.['download/cont_mi.json']?.url, 'earthquake.usgs.gov')
  return {
    asOf: timestamp(shake?.updateTime),
    url,
    peak: number(product?.['maxmmi-grid']),
    review: text(product?.['review-status']),
  }
}

export async function shaking(eventId: string, signal: AbortSignal) {
  if (!/^[a-z0-9_-]{3,50}$/i.test(eventId)) throw new Error('Unknown USGS event')
  const { json } = await readJson(
    'https://earthquake.usgs.gov/earthquakes/feed/v1.0/detail/' + eventId + '.geojson',
    signal,
  )
  const meta = parseShaking(json, eventId)
  const contours = meta.url ? readLines((await readJson(meta.url, signal)).json, 'mmi') : null
  return { ...meta, contours }
}
