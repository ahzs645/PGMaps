import { haversineKm } from '@/lib/geo'
import { AIR_STREAMS } from '@/pages/dev-gov/airMonitoringCatalog'
import { observedAt, parserUrl, reading, request, rowsFor, text } from './bcFeed'
import type { AirStation } from './stations'

export const AQHI_CSV = AIR_STREAMS.aqhiMap.source
const FORECASTS = ['FIRST', 'SECOND', 'THIRD', 'FOURTH']

export interface AqhiReading {
  value: number | null
  display: string
  risk: string
}

export interface AqhiArea {
  name: string
  lat: number
  lng: number
  observed: number | null
  index: AqhiReading
  periods: (AqhiReading & { label: string })[]
  url: string
}

function score(value: unknown, display: unknown, risk: unknown): AqhiReading {
  const raw = reading(value)
  const label = text(display)
  const published = /^(?:\d+(?:\.\d+)?|10\+)$/.test(label) ? label : ''
  return {
    value: raw,
    display: published || (raw === null ? '' : String(raw)),
    risk: published || raw !== null ? text(risk) : '',
  }
}

/** AQHI is a published area health index. Neither the index nor the relative
 * forecast periods can be reconstructed from a station's PM2.5 and timestamp. */
export function parseAqhi(body: string) {
  const rows = rowsFor(body, ['AQHI_AREA', 'LATITUDE', 'LONGITUDE', 'DATE_PST', 'VALUE_CHAR'])
  const unique = new Map<string, AqhiArea>()
  for (const row of rows) {
    const name = text(row.AQHI_AREA)
    const lat = reading(row.LATITUDE, 90)
    const lng = Number(text(row.LONGITUDE))
    if (!name || !lat || !Number.isFinite(lng) || lng >= 0 || lng < -180) continue
    const observed = observedAt(row.DATE_PST)
    const previous = unique.get(name)
    if (previous && (previous.observed ?? 0) >= (observed ?? 0)) continue
    const url = text(row.URL)
    unique.set(name, {
      name,
      lat,
      lng,
      observed,
      index: score(row.VALUE, row.VALUE_CHAR, row.AQHICURRENT_Text1),
      periods: FORECASTS.flatMap((key) => {
        const field = key + '_FORECAST'
        const label = text(row[field + '_LABEL'])
        if (!label) return []
        return [{ label, ...score(row[field], row[field + '_CHAR'], row[field + '_Text1']) }]
      }),
      url: /^https:\/\/www\.env\.gov\.bc\.ca\/epd\/bcairquality\/data\/aqhi\.html\?id=AQHI-[A-Z0-9_-]+$/i.test(url)
        ? url
        : AQHI_CSV,
    })
  }
  if (!unique.size) throw new Error('No BC AQHI reporting areas were returned.')
  return Array.from(unique.values()).sort((a, b) => a.name.localeCompare(b.name))
}

export async function loadAqhi(signal: AbortSignal) {
  return parseAqhi(await request(parserUrl(AQHI_CSV), signal))
}

/** BC publishes representative points, with no area membership field on station rows. */
export function nearestArea(areas: AqhiArea[], station?: Pick<AirStation, 'lat' | 'lng'>) {
  if (!station) return undefined
  let nearest: { area: AqhiArea; km: number } | undefined
  for (const area of areas) {
    const km = haversineKm(station.lat, station.lng, area.lat, area.lng)
    if (!nearest || km < nearest.km) nearest = { area, km }
  }
  return nearest
}
