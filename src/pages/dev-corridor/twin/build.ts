/** Pieces every replay is built from: weather, runs of the models, and the two conditions any line can have. */
import { crossingTime, valueAt, type WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import { equilibriumMoisture, fireOutline } from '@pgmaps/geo-toolkit/calculations/fire-spread'
import { pointOnBearing } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { fireActions } from './actions'
import { best, clip, fireRows, hoursOf, steady, variantsOf, weatherOf, windSeries, type Variant } from './models'
import {
  inHours,
  type Intervention,
  type Point,
  type Station,
  type TwinCondition,
  type TwinSite,
  type Weather,
} from './model'
import { withForecast, type RawForecast } from './forecast'
import { sources } from './sources'
export interface RawStation {
  station: string
  id: string
  point: Point
  hours: (number | null)[][]
}

export const HOUR = 3_600_000
export const at = (iso: string) => Date.parse(iso)

/** A station: its record up to now, the forecast that was out by then after it, and what it went on to record. */
export function station(raw: RawStation, now: number, forecast: RawForecast): Station {
  const time = (row: (number | null)[]) => row[0]! / 60 - now / HOUR
  // The models need every hour: a gap holds the last reading, and rain nobody recorded counts as none.
  const filled = (index: number): WatchSample[] => {
    let last = 0
    return raw.hours.map((row) => {
      last = row[index] ?? last
      return [time(row), index === 5 ? (row[index] ?? 0) : last]
    })
  }
  const recorded = (index: number): WatchSample[] =>
    raw.hours.filter((row) => row[index] !== null).map((row) => [time(row), row[index]!])
  const columns = (read: typeof filled): Weather => ({
    temp: read(1),
    humidity: read(2),
    wind: read(3),
    windFrom: read(4),
    rain: read(5),
  })
  const known = { name: raw.station, id: raw.id, point: raw.point, ...columns(filled) }
  const hours = Math.floor(time(raw.hours[raw.hours.length - 1]))
  return { ...known, ...withForecast(known, forecast, now, hours), record: columns(recorded) }
}

export type Run = { series: WatchSample[]; members: WatchSample[][] }
/**
 * Runs a model on the best forecast, then once on each forecast of the ensemble with a rate drawn for it. A made-up
 * hazard reads no weather: it has 24 runs with the rate alone varied.
 */
export const ensemble = (run: (variant: Variant) => WatchSample[], weather?: Station): Run => {
  const [series, ...members] = variantsOf(weather ? weather.forecast.members.length : 24).map(run)
  return { series, members }
}
export const still = (value: number, end: number) => (): Run => ({ series: steady(value, end), members: [] })
export function crossingWords(condition: Pick<TwinCondition, 'series' | 'rule'>, from = 0): string {
  const time = crossingTime(condition.series, condition.rule.high, condition.rule.direction, from)
  return time === null
    ? 'not reached in this outlook'
    : time <= from + 0.05
      ? 'already passed'
      : `reached ${inHours(time)}`
}
/** The same in a list that is headed Outlook. */
export const brief = (when: string) => when.replace(' in this outlook', '')
/** The same as the end of a sentence about the outlook: `is reached in 4 h in the outlook`. */
export const inOutlook = (when: string) =>
  when.endsWith('outlook') || when.startsWith('already') ? when : `${when} in the outlook`

/** When a fire's front comes within some km in the outlook, as a sentence. */
export const fronts = (km: number, when: string) =>
  when.endsWith('outlook')
    ? `The front does not come within ${km} km in this outlook.`
    : when.startsWith('already')
      ? `The front is within ${km} km already.`
      : `The front passes ${km} km ${when.replace('reached ', '')} in the outlook.`

export function dryFuel(
  site: TwinSite['id'],
  asset: string,
  weather: Station,
  point: Point,
  moisture: ReturnType<typeof moistureOf>,
): TwinCondition {
  const simulate = (items: readonly Intervention[]) => ensemble((variant) => moisture(items, variant), weather)
  const { series, members } = simulate([])
  const value = valueAt(series, 0)
  return {
    id: `fuel-${site}`,
    site,
    asset,
    kind: 'fuel',
    name: 'Dry fuel',
    place: weather.name,
    point,
    unit: '%',
    digits: 1,
    metric: 'fuel_moisture',
    readingOf: 'moisture in fine fuel',
    rule: { direction: 'below', high: 5, medium: 9 },
    thresholdLabel: 'High risk at 5%',
    provenance: 'Derived',
    series,
    members,
    recorded: {
      series: clip(weather.record.temp, 0, series[series.length - 1][0]).map(([time, temperature]) => [
        time,
        equilibriumMoisture(temperature, valueAt(weather.record.humidity, time)),
      ]),
      label: `From the weather recorded at ${weather.name}`,
    },
    consequence: 0.42,
    confidence: 4,
    about: `Needles and grass settle at the moisture the air allows. At ${valueAt(weather.temp, 0).toFixed(0)} °C and ${valueAt(weather.humidity, 0).toFixed(0)}% humidity that is ${value.toFixed(1)}%.`,
    impact: {
      title: 'Any spark near the line takes',
      text: 'Below about 5% nearly every ember that lands in cured fuel starts a new fire.',
    },
    drivers: [
      { label: 'Humidity', share: 62, now: `${valueAt(weather.humidity, 0).toFixed(0)}%` },
      { label: 'Temperature', share: 38, now: `${valueAt(weather.temp, 0).toFixed(0)} °C` },
    ],
    recommendation: {
      Operations: 'Stop hot work and mowing along the line until the evening.',
      Geohazards: 'Recheck after sunset, when the air holds more moisture.',
      'Land and legal': 'Tell contractors on the right-of-way about the hot-work stop.',
    },
    sources: [sources.weather, sources.forecast],
    actions: fireActions({
      asset,
      place: weather.name,
      reading: `Fine fuel at ${value.toFixed(1)}%`,
      when: crossingWords({ series, rule: { direction: 'below', high: 5 } }),
      checks: [
        `${weather.name}: ${valueAt(weather.temp, 0).toFixed(0)} °C, ${valueAt(weather.humidity, 0).toFixed(0)}% humidity`,
      ],
    }).slice(0, 1),
    simulate,
  }
}

export function gust(site: TwinSite['id'], asset: string, weather: Station, point: Point, end: number): TwinCondition {
  const simulate = (items: readonly Intervention[]) =>
    ensemble((variant) => clip(windSeries(weather, items, variant), -38, end), weather)
  const run = simulate([])
  const peak = run.series.filter(([time]) => time >= 0 && time <= 48).reduce((a, b) => (b[1] > a[1] ? b : a))
  return {
    id: `wind-${site}`,
    site,
    asset,
    kind: 'wind',
    name: 'Wind',
    place: weather.name,
    point,
    unit: 'km/h',
    digits: 0,
    metric: 'wind',
    readingOf: 'hourly wind',
    rule: { direction: 'above', high: 40, medium: 25 },
    thresholdLabel: 'High risk at 40 km/h',
    provenance: 'Measured',
    ...run,
    recorded: { series: clip(weather.record.wind, 0, end), label: `Recorded at ${weather.name}` },
    consequence: 0.5,
    confidence: 3,
    about: `The strongest hour in the next two days is ${peak[1].toFixed(0)} km/h, ${inHours(peak[0])}, by the forecast. A shift in direction turns the fire's flank into its head.`,
    impact: {
      title: 'Wind sets the pace of everything else here',
      text: 'It brings branches and trees down on the wires, carries embers further and grounds aircraft.',
    },
    drivers: [
      {
        label: 'Wind shift by the peak',
        share: 70,
        now:
          peak[0] < 0.5
            ? 'none, it is strongest now'
            : `from ${valueAt(weather.windFrom, 0).toFixed(0)}° to ${valueAt(weather.windFrom, peak[0]).toFixed(0)}°`,
      },
      { label: 'Daytime heating', share: 30, now: `${valueAt(weather.temp, 0).toFixed(0)} °C` },
    ],
    recommendation: {
      Operations:
        peak[0] < 0.5
          ? 'The wind is at its strongest now. Hold aerial work until it eases.'
          : `Finish aerial work before the peak, ${inHours(peak[0])}.`,
      Geohazards: 'Rerun the fire outlook when the wind turns.',
      'Land and legal': 'No action needed.',
    },
    sources: [sources.weather, sources.forecast],
    actions: fireActions({
      asset,
      place: weather.name,
      reading: `Wind ${valueAt(run.series, 0).toFixed(0)} km/h`,
      when: crossingWords({ series: run.series, rule: { direction: 'above', high: 40 } }),
      checks: [`${weather.name}: strongest hour ${peak[1].toFixed(0)} km/h, ${inHours(peak[0])}`],
    }).slice(1, 2),
    simulate,
  }
}

/** A box round a line, `margin` metres past its ends and sides, with cut corners. */
export function routeBox(path: readonly Point[], margin: number): Point[] {
  const [west, east] = [Math.min(...path.map((p) => p[0])), Math.max(...path.map((p) => p[0]))]
  const [south, north] = [Math.min(...path.map((p) => p[1])), Math.max(...path.map((p) => p[1]))]
  const [lng] = [pointOnBearing([east, south], 90, margin)[0] - east]
  const lat = pointOnBearing([east, north], 0, margin)[1] - north
  const [w, e, s, n] = [west - lng, east + lng, south - lat, north + lat]
  const [x, y] = [lng / 2, lat / 2]
  return [
    [w + x, s],
    [e - x, s],
    [e, s + y],
    [e, n - y],
    [e - x, n],
    [w + x, n],
    [w, n - y],
    [w, s + y],
    [w + x, s],
  ]
}

/** Fuel moisture hour by hour, wet for a day from any rain that is added. */
export const moistureOf =
  (weather: Station, from: number, end: number) =>
  (items: readonly Intervention[], variant = best): WatchSample[] =>
    hoursOf(weatherOf(weather, variant), from, end).map((hour) => {
      const wet = items.some((item) => item.kind === 'rain' && hour.time >= item.at && hour.time < item.at + 24)
      return [hour.time, equilibriumMoisture(hour.temperature, wet ? 95 : hour.humidity)]
    })

/** Shares of the runs that the likelihood contours stand for. */
export const spreadShares = [0.9, 0.5, 0.1] as const

/** A fire's edge: round the recorded hotspots up to now, and grown from them hour by hour after it. */
export function recordedFire(
  pointsAt: (time: number) => [number, number, number][],
  weather: Station,
  toLine: number,
): Pick<NonNullable<TwinSite['fire']>, 'outlineAt' | 'spreadAt'> {
  const outlines = new Map<string, Point[]>()
  const spreads = new Map<string, ReturnType<NonNullable<TwinSite['fire']>['spreadAt']>>()
  const places = (time: number) => pointsAt(time).map(([lng, lat]): Point => [lng, lat])
  const burning = places(0)
  const named = (items: readonly Intervention[]) => items.map((item) => item.kind + item.at.toFixed(1)).join()
  const grown = (rows: number[][], hour: number) => {
    const low = rows[Math.min(rows.length - 1, Math.floor(hour))]
    const high = rows[Math.ceil(hour)] ?? low
    return fireOutline(
      burning,
      low.map((metres, i) => 250 + (metres + high[i]) / 2),
    )
  }
  return {
    outlineAt(time, items = []) {
      const hour = Math.max(0, Math.min(72, Math.round(time * 2) / 2))
      const key = `${time <= 0 ? Math.round(time) : hour}:${named(items)}`
      let ring = outlines.get(key)
      if (!ring) {
        ring = time <= 0 ? fireOutline(places(time), [250]) : grown(fireRows(weather, items, best, toLine, 73), hour)
        if (outlines.size > 400) outlines.clear()
        outlines.set(key, ring)
      }
      return ring
    },
    spreadAt(time, hours, items = []) {
      const hour = Math.min(72, Math.max(0, Math.round(time)) + hours)
      const key = `${hour}:${named(items)}`
      let list = spreads.get(key)
      if (!list) {
        const runs = variantsOf(weather.forecast.members.length)
          .slice(1)
          .map((variant) => grown(fireRows(weather, items, variant, toLine, 73), hour))
        list = contours(runs)
        if (spreads.size > 60) spreads.clear()
        spreads.set(key, list)
      }
      return list
    },
  }
}

/**
 * How far the given shares of the runs reach. Every run's outline has its points on the same bearings from the same
 * centre, so each bearing is ranked on its own.
 */
export function contours(runs: readonly Point[][]): { share: number; ring: Point[] }[] {
  const all = runs.flat()
  if (!all.length) return []
  const centre = [0, 1].map((k) => all.reduce((sum, point) => sum + point[k], 0) / all.length) as Point
  const ranked = runs[0].map((_, i) =>
    runs
      .map((ring) => ring[i])
      .map((point) => ({ point, reach: (point[0] - centre[0]) ** 2 * 0.4 + (point[1] - centre[1]) ** 2 }))
      .sort((a, b) => b.reach - a.reach),
  )
  return spreadShares.map((share) => ({
    share,
    ring: ranked.map((list) => list[Math.min(list.length - 1, Math.ceil(share * list.length) - 1)].point),
  }))
}
