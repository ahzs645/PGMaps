/** Pieces every replay is built from: weather, runs of the models, and the two conditions any line can have. */
import { crossingTime, valueAt, type WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import { equilibriumMoisture, fireOutline } from '@pgmaps/geo-toolkit/calculations/fire-spread'
import { pointOnBearing } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { fireActions } from './actions'
import { clip, fireRows, hoursOf, steady, variants, windSeries } from './models'
import { inHours, type Intervention, type Point, type Station, type TwinCondition, type TwinSite } from './model'
import { sources } from './sources'
export interface RawStation {
  station: string
  id: string
  point: Point
  hours: (number | null)[][]
}

export const HOUR = 3_600_000
export const at = (iso: string) => Date.parse(iso)

export function station(raw: RawStation, now: number): Station {
  const column = (index: number): WatchSample[] => {
    let last = 0
    return raw.hours.map((row) => {
      last = row[index] ?? last
      return [row[0]! / 60 - now / HOUR, index === 5 ? (row[index] ?? 0) : last]
    })
  }
  return {
    name: raw.station,
    id: raw.id,
    point: raw.point,
    temp: column(1),
    humidity: column(2),
    wind: column(3),
    windFrom: column(4),
    rain: column(5),
  }
}

export type Run = { series: WatchSample[]; members: WatchSample[][] }
/** Runs a model for the record and for every variant of it. */
export const ensemble = (run: (variant: (typeof variants)[number]) => WatchSample[]): Run => {
  const [series, ...members] = variants.map(run)
  return { series, members }
}
export const still = (value: number, end: number) => (): Run => ({ series: steady(value, end), members: [] })
export function crossingWords(condition: Pick<TwinCondition, 'series' | 'rule'>, from = 0): string {
  const time = crossingTime(condition.series, condition.rule.high, condition.rule.direction, from)
  return time === null
    ? 'not passed in this outlook'
    : time <= from + 0.05
      ? 'already passed'
      : `passed ${inHours(time)}`
}

export function dryFuel(
  site: TwinSite['id'],
  asset: string,
  weather: Station,
  point: Point,
  moisture: (items: readonly Intervention[]) => WatchSample[],
): TwinCondition {
  const series = moisture([])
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
    members: [],
    likelihood: value <= 5 ? { value: 0.92, words: 'Already there' } : { value: 0.12, words: 'Unlikely' },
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
    sources: [sources.weather],
    actions: fireActions({
      asset,
      place: weather.name,
      reading: `Fine fuel at ${value.toFixed(1)}%`,
      when: crossingWords({ series, rule: { direction: 'below', high: 5 } }),
      checks: [
        `${weather.name}: ${valueAt(weather.temp, 0).toFixed(0)} °C, ${valueAt(weather.humidity, 0).toFixed(0)}% humidity`,
      ],
    }).slice(0, 1),
    simulate: (items) => ({ series: moisture(items), members: [] }),
  }
}

export function gust(site: TwinSite['id'], asset: string, weather: Station, point: Point, end: number): TwinCondition {
  const simulate = (items: readonly Intervention[]) =>
    ensemble((variant) => clip(windSeries(weather, items, variant), -38, end))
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
    consequence: 0.5,
    confidence: 3,
    about: `The strongest hour in the next two days is ${peak[1].toFixed(0)} km/h, ${inHours(peak[0])}. A shift in direction turns the fire's flank into its head.`,
    impact: {
      title: 'Wind sets the pace of everything else here',
      text: 'Conductors swing, embers carry further and aircraft are grounded.',
    },
    drivers: [
      {
        label: 'Evening wind shift',
        share: 70,
        now: `from ${valueAt(weather.windFrom, 0).toFixed(0)}° to ${valueAt(weather.windFrom, peak[0]).toFixed(0)}°`,
      },
      { label: 'Daytime heating', share: 30, now: `${valueAt(weather.temp, 0).toFixed(0)} °C` },
    ],
    recommendation: {
      Operations: `Finish aerial work before the peak, ${inHours(peak[0])}.`,
      Geohazards: 'Rerun the fire outlook when the wind turns.',
      'Land and legal': 'No action needed.',
    },
    sources: [sources.weather],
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
  (items: readonly Intervention[]): WatchSample[] =>
    hoursOf(weather, from, end).map((hour) => {
      const wet = items.some((item) => item.kind === 'rain' && hour.time >= item.at && hour.time < item.at + 24)
      return [hour.time, equilibriumMoisture(hour.temperature, wet ? 95 : hour.humidity)]
    })

/** A fire's edge: round the recorded hotspots up to now, and grown from them hour by hour after it. */
export function outlineOf(
  pointsAt: (time: number) => [number, number, number][],
  weather: Station,
  toLine: number,
): NonNullable<TwinSite['fire']>['outlineAt'] {
  const outlines = new Map<string, Point[]>()
  const places = (time: number) => pointsAt(time).map(([lng, lat]): Point => [lng, lat])
  const burning = places(0)
  return (time, items = []) => {
    const hour = Math.max(0, Math.min(72, Math.round(time * 2) / 2))
    const key = `${time <= 0 ? Math.round(time) : hour}:${items.map((item) => item.kind + item.at.toFixed(1)).join()}`
    let ring = outlines.get(key)
    if (!ring) {
      if (time <= 0) ring = fireOutline(places(time), [250])
      else {
        const rows = fireRows(weather, items, variants[0], toLine, 73)
        const low = rows[Math.floor(hour)]
        const high = rows[Math.ceil(hour)] ?? low
        ring = fireOutline(
          burning,
          low.map((metres, i) => 250 + (metres + high[i]) / 2),
        )
      }
      if (outlines.size > 400) outlines.clear()
      outlines.set(key, ring)
    }
    return ring
  }
}
