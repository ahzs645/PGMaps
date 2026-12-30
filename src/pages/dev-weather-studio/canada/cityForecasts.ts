/**
 * City forecasts for the point inspector. ECCC's own collection is read by the shared
 * `@/lib/weather/cityForecasts`; the dated Esri Canada relay below is the studio's fallback.
 */
import { readCityForecasts, type CityForecast as CityPage } from '@/lib/weather/cityForecasts'

export interface CityForecast {
  name: string
  longitude: number
  latitude: number
  updated: number
  periods: { name: string; summary: string }[]
}
export type CityFeature = NonNullable<Parameters<typeof readCityForecasts>[0]['features']>[number]

export function fromCityPage({ name, longitude, latitude, updated, periods }: CityPage): CityForecast {
  return {
    name,
    longitude,
    latitude,
    updated: updated ? Date.parse(updated) : NaN,
    periods: periods.map((period) => ({ name: period.name, summary: period.summary })),
  }
}

export const RELAY_CREDIT = 'https://www.arcgis.com/home/item.html?id=d4ed1027104447548e13d8767af2ca1e'
const RELAY =
  'https://services.arcgis.com/wjcPoefzjpzCgffS/arcgis/rest/services/Environment_Canada_Live_Weather_Conditions/FeatureServer/0/query'

export function relayUrl(bbox: readonly number[], limit: number) {
  return (
    RELAY +
    '?where=1%3D1&geometry=' +
    bbox.join(',') +
    '&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&outFields=Station_Name,Updated,Forecast' +
    '&resultRecordCount=' +
    limit +
    '&f=geojson'
  )
}

/** Esri Canada republishes ECCC RSS. Its Updated field timestamps the relay record.
 * Read period text only, never inject the feed's HTML or infer a station observation time. */
export function readRelay({ features }: { features: CityFeature[] }): CityForecast[] {
  return features.flatMap(({ properties, geometry }) => {
    const [longitude, latitude] = geometry?.coordinates ?? []
    const { Station_Name: name, Forecast: text, Updated: updated } = properties ?? {}
    if (typeof name !== 'string' || !name.trim() || typeof text !== 'string' || typeof updated !== 'number') return []
    const periods = text.split(/<br\s*\/?>/i).flatMap((part) => {
      const match = /^<b>([^<]+):<\/b>\s*([^<]+)$/i.exec(part.trim())
      return match ? [{ name: match[1].trim(), summary: match[2].trim() }] : []
    })
    return [{ name: name.trim(), longitude, latitude, updated, periods }]
  })
}
