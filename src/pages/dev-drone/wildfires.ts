import type { Site } from './weather'
import { haversineKm } from '@/lib/geo'

export const FIRE_URL =
  'https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/BCWS_ActiveFires_PublicView/FeatureServer/0/query?' +
  new URLSearchParams({
    where: "FIRE_STATUS <> 'Out' OR FIRE_STATUS IS NULL",
    outFields: 'FIRE_NUMBER,FIRE_STATUS,INCIDENT_NAME',
    outSR: '4326',
    f: 'geojson',
  })
type Incidents = GeoJSON.FeatureCollection<
  GeoJSON.Point,
  { FIRE_NUMBER: string; FIRE_STATUS: string | null; INCIDENT_NAME: string | null }
>

export function parseFires(input: unknown): Incidents {
  const data = input as Incidents & {
    exceededTransferLimit?: boolean
    properties?: { exceededTransferLimit?: boolean }
  }
  if (
    data?.type !== 'FeatureCollection' ||
    !Array.isArray(data.features) ||
    data.exceededTransferLimit ||
    data.properties?.exceededTransferLimit
  )
    throw Error('Missing or incomplete incident data')
  for (const f of data.features) {
    if (f?.geometry?.type !== 'Point' || !f.properties?.FIRE_NUMBER) throw Error('Missing fire location')
    const [x, y] = f.geometry.coordinates
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90)
      throw Error('Invalid location')
  }
  return { type: 'FeatureCollection', features: data.features.filter((f) => f.properties.FIRE_STATUS !== 'Out') }
}

export function closestFire(data: Incidents, site: Site) {
  return data.features
    .map(
      ({
        properties,
        geometry: {
          coordinates: [lng, lat],
        },
      }) => ({
        id: properties.FIRE_NUMBER,
        status: properties.FIRE_STATUS ?? 'Status unknown',
        lng,
        lat,
        km: haversineKm(site.lat, site.lng, lat, lng),
      }),
    )
    .sort((a, b) => a.km - b.km)[0]
}
