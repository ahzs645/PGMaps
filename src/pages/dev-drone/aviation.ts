import { point } from '@turf/helpers'
import { bearingDegrees } from '../dev-forestry/visibility'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { csvParse } from 'd3-dsv'
import { haversineKm } from '@/lib/geo'
import type { Site } from './weather'

export const AIRPORTS_URL = 'https://ourairports.com/countries/CA/BC/airports.csv'
export const PLACE_TYPES = {
  airport: { label: 'Airports & water bases', color: '#5b21b6' },
  heliport: { label: 'Heliports', color: '#be185d' },
}

type Place = { id: string; name: string; kind: keyof typeof PLACE_TYPES }
export type Places = GeoJSON.FeatureCollection<GeoJSON.Point, Place>

export function parsePlaces(csv: string): Places {
  const features: Places['features'] = []
  for (const row of csvParse(csv)) {
    const { type, ident, name, latitude_deg, longitude_deg } = row
    if (!type || !ident || !name || !latitude_deg?.trim() || !longitude_deg?.trim()) continue
    if (!['small_airport', 'medium_airport', 'large_airport', 'seaplane_base', 'heliport'].includes(type)) continue
    const x = Number(longitude_deg)
    const y = Number(latitude_deg)
    if (!(Math.abs(x) <= 180 && Math.abs(y) <= 90)) continue
    features.push({
      type: 'Feature',
      properties: { id: ident, name, kind: type === 'heliport' ? 'heliport' : 'airport' },
      geometry: { type: 'Point', coordinates: [x, y] },
    })
  }
  if (!features.length) throw Error('Missing aviation sites')
  return { type: 'FeatureCollection', features }
}

export function nearest(places: Places, site: Site) {
  return places.features
    .map(
      ({
        geometry: {
          coordinates: [lng, lat],
        },
        properties,
      }) => ({
        ...properties,
        lng,
        lat,
        km: haversineKm(site.lat, site.lng, lat, lng),
        degrees: Math.round(bearingDegrees(site, { lng, lat })) % 360,
      }),
    )
    .sort((a, b) => a.km - b.km)
    .slice(0, 3)
}

type Zone = GeoJSON.Polygon | GeoJSON.MultiPolygon
export type Zones = GeoJSON.FeatureCollection<Zone | GeoJSON.Point, { id: number; name: string; category: string }>
function validPolygon(rings: unknown) {
  return (
    Array.isArray(rings) &&
    rings.length > 0 &&
    rings.every(
      (ring) =>
        Array.isArray(ring) &&
        ring.length >= 4 &&
        ring.every(
          (p) =>
            Array.isArray(p) &&
            Number.isFinite(p[0]) &&
            Math.abs(p[0]) <= 180 &&
            Number.isFinite(p[1]) &&
            Math.abs(p[1]) <= 90,
        ) &&
        ring[0][0] === ring[ring.length - 1][0] &&
        ring[0][1] === ring[ring.length - 1][1],
    )
  )
}

export function parseZones(text: string): Zones {
  const input = JSON.parse(text)
  const rows: GeoJSON.Feature[] = input?.type === 'FeatureCollection' ? input.features : [input]
  if (!Array.isArray(rows) || !rows.length) throw Error('Empty zone file')
  // Reject a partial import. Dropping a malformed zone would hide a possible overlap.
  const features = rows.map((row, index): Zones['features'][number] => {
    const g = row?.geometry
    if (row?.type !== 'Feature' || !g) throw Error('Missing geometry')
    if (g.type === 'Point') {
      const [lng, lat] = g.coordinates
      if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90)
        throw Error('Invalid point')
    } else if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
      const polygons = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
      if (!Array.isArray(polygons) || !polygons.length || !polygons.every(validPolygon))
        throw Error('Invalid coordinates')
    } else throw Error('Expected points or polygons')
    const p = row.properties
    const name = String(p?.name ?? p?.NAME ?? row.id ?? 'Feature ' + (index + 1))
    const category = String(p?.category ?? p?.type ?? 'Other')
    return {
      type: 'Feature',
      geometry: { type: g.type, coordinates: g.coordinates } as Zone | GeoJSON.Point,
      properties: { id: index, name, category },
    }
  })
  return { type: 'FeatureCollection', features }
}

export function overlaps<P>(zones: GeoJSON.FeatureCollection<Zone | GeoJSON.Point, P>, site: Site) {
  const pin = point([site.lng, site.lat])
  return zones.features.filter((f) => f.geometry.type !== 'Point' && booleanPointInPolygon(pin, f.geometry))
}

export const AIRSPACE_TYPES = {
  restricted: { label: 'Restricted', color: '#be123c' },
  danger: { label: 'Danger', color: '#c2410c' },
  class: { label: 'Classed airspace', color: '#1d4ed8' },
}
export type Volumes = GeoJSON.FeatureCollection<
  Zone,
  {
    id: string
    name: string
    category: keyof typeof AIRSPACE_TYPES | 'fir' | 'airway'
    detail: string
    lower: string
    upper: string
    byNotam: true | null
    updated: string
  }
>
export type Parks = GeoJSON.FeatureCollection<Zone, { id: string; name: string; category: 'park'; detail: string }>

export function selectAirspace(data: Volumes | null | undefined, ground: boolean): Volumes {
  return {
    type: 'FeatureCollection',
    features:
      data?.features.filter(
        ({ properties: p }) => p.category !== 'fir' && p.category !== 'airway' && (!ground || p.lower === 'GND'),
      ) ?? [],
  }
}
