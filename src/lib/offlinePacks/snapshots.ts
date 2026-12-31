/**
 * The two dated snapshots a pack can keep: Avalanche Canada's forecast for the pack's area and an
 * Open-Meteo forecast for its centre. Each is stored as the API's own JSON with the time it was
 * fetched, parsed again by the same readers the online map uses (`avalancheCanada/forecast.ts`,
 * `mapApps/localWeather.ts`) whenever it is shown, and shown only with its dates: an avalanche
 * forecast past its valid-until is greyed and never coloured as today's danger.
 *
 * Pure: no DOM, React Native or network access. The caller fetches.
 */
import {
  AVALANCHE_CANADA_API,
  FORECAST_LANGUAGE,
  DANGER_RATING_COLOURS,
  parseForecastProduct,
  type DangerRating,
} from '@/lib/avalancheCanada/forecast'
import { forecastUrl, readForecast } from '@/lib/mapApps/localWeather'
import type { MapBounds } from '@/lib/mapApps/places'
import type { LngLat } from './model'

const HOUR = 3600_000

// ---------------------------------------------------------------------------------------------
// Avalanche forecast

export interface AvalancheSnapshot {
  fetchedAt: string
  /** One `products/point` payload per distinct forecast area under the pack. */
  payloads: unknown[]
}

/** The centre and the four corners pulled a tenth inward: enough to find each forecast area a pack crosses. */
export function avalancheSamplePoints(bounds: MapBounds): LngLat[] {
  const [w, s, e, n] = bounds
  const dx = (e - w) / 10,
    dy = (n - s) / 10
  return [
    [(w + e) / 2, (s + n) / 2],
    [w + dx, s + dy],
    [e - dx, s + dy],
    [w + dx, n - dy],
    [e - dx, n - dy],
  ]
}

export function avalanchePointUrl([lng, lat]: LngLat) {
  return `${AVALANCHE_CANADA_API}/forecasts/${FORECAST_LANGUAGE}/products/point?lat=${lat.toFixed(4)}&long=${lng.toFixed(4)}`
}

/** Keeps one payload per forecast product; drops empty points (outside every forecast area). */
export function avalancheSnapshot(payloads: readonly unknown[], fetchedAt: Date): AvalancheSnapshot {
  const seen = new Set<string>()
  const kept: unknown[] = []
  for (const payload of payloads) {
    const product = parseForecastProduct(payload)
    if (!product) continue
    const key = product.id ?? product.areaId
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(payload)
  }
  return { fetchedAt: fetchedAt.toISOString(), payloads: kept }
}

/** The earliest valid-until among the products; a product without one lasts 24 hours from its issue. */
export function avalancheExpiry(snapshot: AvalancheSnapshot): string | undefined {
  const times = snapshot.payloads.flatMap((payload) => {
    const product = parseForecastProduct(payload)
    if (!product) return []
    const until = product.validUntil && Date.parse(product.validUntil)
    if (until) return [until]
    const issued = (product.issued && Date.parse(product.issued)) || Date.parse(snapshot.fetchedAt)
    return [issued + 24 * HOUR]
  })
  return times.length ? new Date(Math.min(...times)).toISOString() : undefined
}

/** The greys a past forecast's ratings are drawn in, so no expired rating keeps a danger colour. */
export const EXPIRED_RATING_COLOUR = '#c4c7cc'

export interface AvalancheBandView {
  band: 'Alpine' | 'Treeline' | 'Below treeline'
  label: string
  colour: string
}
export interface AvalancheDayView {
  /** The day's name as the forecast gives it ("Saturday"), with its date where the payload has one. */
  label: string
  date?: string
  /** The first day is the forecast; later days are outlooks. */
  outlook: boolean
  bands: AvalancheBandView[]
}
export interface AvalancheProductView {
  title: string
  issued: string | null
  validUntil: string | null
  timezone: string | null
  expired: boolean
  /** Plain text for the top of the card, e.g. "Expired · was valid until …". */
  status: string
  days: AvalancheDayView[]
  highlights: string
  url: string | null
}

function rawDayDates(payload: unknown): (string | undefined)[] {
  const report = (payload as { report?: { dangerRatings?: unknown } } | null)?.report
  const list = Array.isArray(report?.dangerRatings) ? report.dangerRatings : []
  return list.map((entry: unknown) => {
    const value = (entry as { date?: { value?: unknown } } | null)?.date?.value
    return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : undefined
  })
}

/**
 * How to show the snapshot at `now`. Past its valid-until every rating is grey and the card says
 * so; before then the ratings keep their danger colours. `format` writes a time for display.
 */
export function avalancheView(
  snapshot: AvalancheSnapshot,
  now: Date,
  format: (iso: string, timezone: string | null) => string,
): AvalancheProductView[] {
  return snapshot.payloads.flatMap((payload) => {
    const product = parseForecastProduct(payload)
    if (!product) return []
    const until = product.validUntil ? Date.parse(product.validUntil) : NaN
    const expired = !(until > now.getTime())
    const dates = rawDayDates(payload)
    const band = (name: AvalancheBandView['band'], rating: DangerRating): AvalancheBandView => ({
      band: name,
      label: rating.display,
      colour: expired ? EXPIRED_RATING_COLOUR : rating.colour || DANGER_RATING_COLOURS.norating,
    })
    const status = expired
      ? product.validUntil
        ? `Expired · was valid until ${format(product.validUntil, product.timezone)}`
        : 'Expired · no valid-until in the forecast'
      : `Valid until ${format(product.validUntil!, product.timezone)}`
    return [
      {
        title: product.title || 'Avalanche forecast',
        issued: product.issued,
        validUntil: product.validUntil,
        timezone: product.timezone,
        expired,
        status,
        url: product.url,
        highlights: product.highlights,
        days: product.days.map((day, i) => ({
          label: day.day || `Day ${i + 1}`,
          date: dates[i],
          outlook: i > 0,
          bands: [
            band('Alpine', day.alpine),
            band('Treeline', day.treeline),
            band('Below treeline', day.belowTreeline),
          ],
        })),
      },
    ]
  })
}

export function validAvalancheSnapshot(value: unknown): value is AvalancheSnapshot {
  const v = value as AvalancheSnapshot | null
  return (
    !!v &&
    typeof v.fetchedAt === 'string' &&
    Number.isFinite(Date.parse(v.fetchedAt)) &&
    Array.isArray(v.payloads) &&
    v.payloads.length <= 5
  )
}

// ---------------------------------------------------------------------------------------------
// Weather

export interface WeatherSnapshot {
  fetchedAt: string
  at: LngLat
  payload: unknown
}

/** A weather snapshot is "old" this long after it was fetched; its daily rows stay readable until the last day ends. */
export const WEATHER_STALE_AFTER_MS = 3 * HOUR

export function weatherSnapshotUrl(at: LngLat) {
  return forecastUrl(at)
}

/** Checks the payload with the online reader before it is kept. */
export function weatherSnapshot(payload: unknown, at: LngLat, fetchedAt: Date): WeatherSnapshot {
  readForecast(payload)
  return { fetchedAt: fetchedAt.toISOString(), at, payload }
}

/** The end of the last forecast day in the forecast's own time zone, as UTC. */
export function weatherExpiry(snapshot: WeatherSnapshot): string | undefined {
  const p = snapshot.payload as { daily?: { time?: unknown }; utc_offset_seconds?: unknown } | null
  const days = Array.isArray(p?.daily?.time) ? (p.daily.time as unknown[]) : []
  const last = days[days.length - 1]
  if (typeof last !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(last)) return
  const offset = typeof p?.utc_offset_seconds === 'number' ? p.utc_offset_seconds : 0
  return new Date(Date.parse(last + 'T24:00:00Z') - offset * 1000).toISOString()
}

export function weatherStaleAt(snapshot: WeatherSnapshot): string {
  return new Date(Date.parse(snapshot.fetchedAt) + WEATHER_STALE_AFTER_MS).toISOString()
}

export interface WeatherView {
  /** "Fetched Sat 19 Dec, 3:10 p.m. · 5 h ago" style line, built by the caller's formatter. */
  fetched: string
  stale: boolean
  expired: boolean
  /** The conditions at fetch time, labelled with that time; never presented as now. */
  then: { temperature: string; condition: string; at: string; date: string }
  /** Days still to come at `now` (or all, greyed, once expired). */
  days: { date: string; high: string; low: string; condition: string; precip: string; past: boolean }[]
}

export function weatherView(snapshot: WeatherSnapshot, now: Date, format: (iso: string) => string): WeatherView {
  const forecast = readForecast(snapshot.payload)
  const staleAt = Date.parse(weatherStaleAt(snapshot))
  const expiry = weatherExpiry(snapshot)
  const p = snapshot.payload as { utc_offset_seconds?: unknown }
  const offset = typeof p.utc_offset_seconds === 'number' ? p.utc_offset_seconds : 0
  const localToday = new Date(now.getTime() + offset * 1000).toISOString().slice(0, 10)
  return {
    fetched: format(snapshot.fetchedAt),
    stale: now.getTime() >= staleAt,
    expired: !!expiry && now.getTime() >= Date.parse(expiry),
    then: { temperature: forecast.temperature, condition: forecast.condition, at: forecast.at, date: forecast.date },
    days: forecast.days.map((d) => ({
      date: d.date,
      high: d.high,
      low: d.low,
      condition: d.condition,
      precip: d.precip,
      past: d.date < localToday,
    })),
  }
}

export function validWeatherSnapshot(value: unknown): value is WeatherSnapshot {
  const v = value as WeatherSnapshot | null
  return (
    !!v &&
    typeof v.fetchedAt === 'string' &&
    Number.isFinite(Date.parse(v.fetchedAt)) &&
    Array.isArray(v.at) &&
    v.at.length === 2 &&
    v.at.every(Number.isFinite)
  )
}
