/** The replay's own small models. Each is plain and stated; none is a forecast product. They run on the weather forecast of the day. */
import type { WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { bearingTo, nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { fireApproach, fireGrowth, type FireHour } from '@pgmaps/geo-toolkit/calculations/fire-spread'
import type { Intervention, InterventionKind, Point, Station, Weather } from './model'

const active = (items: readonly Intervention[], kind: InterventionKind, time: number, hours: number) =>
  items.filter((item) => item.kind === kind && time >= item.at && time < item.at + hours).length
/** Millimetres an added rain drops in the hour that ends at `time`, which is how the record counts rain. */
const added = (items: readonly Intervention[], time: number) =>
  items
    .filter((item) => item.kind === 'rain')
    .reduce((sum, { at }) => sum + Math.max(0, Math.min(time, at + 12) - Math.max(time - 1, at)), 0) *
  (40 / 12)
const since = (items: readonly Intervention[], kind: InterventionKind, time: number) =>
  items.some((item) => item.kind === kind && time >= item.at)

/** Hours it takes to trim a span, here and in the work plan. */
export const TRIM_HOURS = 7

/**
 * One way things could go: which run of the weather ensemble, and how fast the ground, the bank or the fire answers it.
 * The first is the best single forecast at the rates as set.
 */
export interface Variant {
  /** Place in the ensemble; null for the best single forecast. */
  member: number | null
  rate: number
}
/** Fixed draws between 0 and 1 that fill the range evenly. */
const halton = (base: number, i: number) => {
  let [value, share, n] = [0, 1 / base, i]
  while (n) {
    value += (n % base) * share
    n = Math.floor(n / base)
    share /= base
  }
  return value
}
/** The rates are fixed draws, varied by hand by up to 45%, so a likelihood is the same on every visit. */
export const variantsOf = (runs: number): Variant[] =>
  Array.from({ length: runs + 1 }, (_, i) => {
    if (!i) return { member: null, rate: 1 }
    return { member: i - 1, rate: 1 + 0.45 * (halton(7, i) * 2 - 1) }
  })
/** The best estimate alone. */
export const [best] = variantsOf(0)
/** The weather a variant runs on. */
export const weatherOf = (station: Station, { member }: Variant): Weather =>
  member === null ? station : station.forecast.members[member]

export function hoursOf(station: Weather, from: number, to: number): (FireHour & { time: number; rain: number })[] {
  return station.temp
    .map(([time, temperature], i) => ({
      time,
      temperature,
      humidity: station.humidity[i][1],
      wind: station.wind[i][1],
      windFrom: station.windFrom[i][1],
      rain: station.rain[i][1],
    }))
    .filter(({ time }) => time >= from && time < to)
}

/** The bearing a wind blows on to carry the fire from its nearest detection to the line. */
export function bearingToLine(points: readonly Point[], line: readonly Point[]): number {
  const nearest = points
    .map((point) => ({ point, onto: nearestOnLine(point, line) }))
    .reduce((a, b) => (b.onto.distance < a.onto.distance ? b : a))
  return bearingTo(nearest.point, nearest.onto.point)
}

/** How far the fire's edge moves on every bearing by each hour, by the Canadian FBP equations on a C-7 fuel. */
export function fireRows(
  station: Station,
  items: readonly Intervention[],
  variant: Variant,
  toLine: number,
  end: number,
): number[][] {
  const hours = hoursOf(weatherOf(station, variant), 0, end).map((hour) => {
    // Rain keeps the fine fuel wet while it falls and for a day after.
    const wet = active(items, 'rain', hour.time, 12) ? 97 : active(items, 'rain', hour.time, 36) ? 88 : 0
    // The added wind blows at the line: the case worth testing.
    const blown = active(items, 'wind', hour.time, 8) > 0
    return {
      ...hour,
      humidity: Math.max(hour.humidity, wet),
      wind: hour.wind * (blown ? 1.8 : 1),
      windFrom: blown ? (toLine + 180) % 360 : hour.windFrom,
    }
  })
  const rows = fireGrowth(hours, 'C-7').map((row) => row.map((metres) => metres * variant.rate))
  // A break holds three quarters of the spread that comes after it.
  const from = items.filter((item) => item.kind === 'firebreak').map((item) => Math.max(0, Math.round(item.at)))
  const held = Math.min(...from)
  return Number.isFinite(held) && rows[held]
    ? rows.map((row, i) => (i <= held ? row : row.map((metres, k) => rows[held][k] + (metres - rows[held][k]) * 0.25)))
    : rows
}

/** Kilometres from the fire's edge to a line, hour by hour. */
export function frontDistance(
  points: readonly Point[],
  line: readonly Point[],
  station: Station,
  items: readonly Intervention[],
  variant: Variant,
  end: number,
): WatchSample[] {
  // The nearest detections decide it; the far side of a 45,000 ha fire does not.
  const near = points
    .map((point) => ({ point, distance: nearestOnLine(point, line).distance }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 24)
    .map(({ point }) => point)
  const growth = fireRows(station, items, variant, bearingToLine(near, line), end)
  return (fireApproach(near, line, growth, 600)?.remaining ?? []).map((metres, i): WatchSample => [i, metres / 1000])
}

/** A tank that rain fills and the river drains: m³/s from hourly rain. */
export interface Catchment {
  /** Flow it starts from and falls back to. */
  base: number
  /** Hours for the store to fall to 37%. */
  keep: number
  /** m³/s for each mm/h that reaches the river in the long run. */
  gain: number
  /** mm/h that never arrives. */
  loss: number
  /** Wetness of the ground, mm, at which half of the rest runs off. At 0 all of it does. */
  wet: number
  /** Model over gauge on storms it had not seen, smallest first. The runs of an ensemble spread over these. */
  held?: readonly number[]
}
/** What each run of an ensemble multiplies the gain by: even steps through the measured errors, in a fixed shuffled order. */
export function gainsOf(held: readonly number[], runs: number): number[] {
  const draws = Array.from({ length: runs }, (_, i) => halton(5, i + 1))
  const order = [...draws].sort((a, b) => a - b)
  return draws.map((draw) => {
    const place = ((order.indexOf(draw) + 0.5) / runs) * (held.length - 1)
    const [low, high] = [held[Math.floor(place)], held[Math.ceil(place)]]
    return 1 / (low * (high / low) ** (place % 1))
  })
}
export function riverFlow(
  station: Station,
  catchment: Catchment,
  items: readonly Intervention[] = [],
  variant: Variant = best,
): WatchSample[] {
  const decay = Math.exp(-1 / catchment.keep)
  const { held, wet } = catchment
  const { member } = variant
  const gain = catchment.gain * (held && member !== null ? gainsOf(held, station.forecast.members.length)[member] : 1)
  let [flow, store] = [catchment.base, 0]
  return weatherOf(station, variant).rain.map(([time, fallen]) => {
    const rain = fallen + added(items, time)
    store = store * 0.988 + rain
    const runs = store ? store / (store + wet) : 0
    flow =
      catchment.base + (flow - catchment.base) * decay + gain * Math.max(0, rain - catchment.loss) * runs * (1 - decay)
    const surge = items
      .filter((item) => item.kind === 'flood' && time >= item.at && time <= item.at + 8)
      .reduce((sum, item) => sum + 120 * Math.sin((Math.PI * (time - item.at)) / 8), 0)
    return [time, flow + surge]
  })
}
/** Metres of ground left between the river and a pipe as the bank goes, once the flow is past `start`. */
export function bankLeft(
  flow: readonly WatchSample[],
  metres: number,
  { start, rate }: { start: number; rate: number },
  items: readonly Intervention[] = [],
  variant: Variant = best,
): WatchSample[] {
  let left = metres
  return flow.map(([time, value]): WatchSample => {
    if (time > 0) {
      // Rock placed part way through the hour holds the bank for the rest of it.
      const placed = Math.min(...items.filter((item) => item.kind === 'armour').map((item) => item.at))
      const armoured = 1 - 0.88 * Math.min(1, Math.max(0, time - placed))
      left -= Math.max(0, value / start - 1) * rate * variant.rate * armoured
    }
    return [time, Math.max(0, left)]
  })
}

/** Share of the soil's pores filled, from hourly rain that drains 1.2% an hour. */
export function soilWater(
  stations: readonly Station[],
  capacity: number,
  items: readonly Intervention[] = [],
  variant: Variant = best,
): WatchSample[] {
  let store = 0.35 * capacity
  const falls = stations.map((station) => weatherOf(station, variant).rain)
  return falls[0].map(([time], i): WatchSample => {
    const fallen = falls.reduce((sum, rain) => sum + (rain[i]?.[1] ?? 0), 0) / falls.length
    store = store * 0.988 + fallen + added(items, time)
    store = Math.min(store, since(items, 'drainage', time) ? capacity * 0.5 : capacity)
    return [time, store / capacity]
  })
}

export const soil = { cohesion: 12, friction: 32, depth: 2, weight: 18 }
/** Factor of safety of a long uniform slope: strength over load, with water in the pores and shaking of `quake` g. */
export function slopeSafety(slope: number, water: number, { quake = 0, strength = 1 } = {}): number {
  const angle = (Math.max(1, slope) * Math.PI) / 180
  const load = soil.weight * soil.depth * (Math.sin(angle) + quake * Math.cos(angle)) * Math.cos(angle)
  const normal =
    soil.weight * soil.depth * (Math.cos(angle) - quake * Math.sin(angle)) * Math.cos(angle) -
    9.81 * water * soil.depth * Math.cos(angle) ** 2
  const held = soil.cohesion + Math.max(0, normal) * Math.tan((soil.friction * Math.PI) / 180)
  return Math.min(9.9, (strength * held) / load)
}
export const slopeSeries = (
  slope: number,
  water: readonly WatchSample[],
  items: readonly Intervention[] = [],
  variant: Variant = best,
): WatchSample[] =>
  water.map(([time, share]) => [
    time,
    slopeSafety(slope, share, {
      quake: active(items, 'quake', time, 1) ? 0.12 : 0,
      strength: (since(items, 'ground', time) ? 0.75 : 1) * (1 + (variant.rate - 1) * 0.25),
    }),
  ])

/** Rain of the last 24 h, mm. */
export const dayRain = (station: Station, items: readonly Intervention[] = [], variant: Variant = best) =>
  daySums(weatherOf(station, variant).rain.map(([time, value]) => [time, value + added(items, time)]))
export const daySums = (hourly: readonly WatchSample[]) =>
  hourly.map(
    ([time], i): WatchSample => [
      time,
      hourly.slice(Math.max(0, i - 23), i + 1).reduce((sum, [, value]) => sum + value, 0),
    ],
  )

export const windSeries = (station: Station, items: readonly Intervention[] = [], variant: Variant = best) =>
  weatherOf(station, variant).wind.map(
    ([time, value]): WatchSample => [time, value * (active(items, 'wind', time, 8) ? 1.8 : 1)],
  )
type Runs = { series: WatchSample[]; members: WatchSample[][] }
/** One reading up to an hour and another after it. Between two samples a straight line would start to turn too soon. */
function turnAt(before: WatchSample[], after: WatchSample[], at: number): WatchSample[] {
  if (after === before || after.every(([time, value]) => Math.abs(value - valueAt(before, time)) < 1e-9)) return after
  const value = valueAt(before, at)
  return [
    ...before.filter(([time]) => time < at),
    [at, value],
    ...after.filter((sample) => sample[0] > at || (sample[0] === at && Math.abs(sample[1] - value) > 1e-9)),
  ]
}
/** A model that reads exactly as it did until each event or piece of work starts. The models step by the hour. */
export function fromTheirStart(simulate: (items: readonly Intervention[]) => Runs) {
  const done = new Map<string, Runs>()
  const run = (items: readonly Intervention[]): Runs => {
    const sorted = [...items].sort((a, b) => a.at - b.at)
    const key = sorted.map((item) => `${item.kind}${item.at}`).join()
    let result = done.get(key)
    if (result) return result
    result = simulate(sorted)
    const at = sorted[sorted.length - 1]?.at
    if (at !== undefined) {
      const before = run(sorted.filter((item) => item.at < at))
      result = {
        series: turnAt(before.series, result.series, at),
        members: result.members.map((member, i) =>
          before.members[i] ? turnAt(before.members[i], member, at) : member,
        ),
      }
    }
    if (done.size > 24) done.clear()
    done.set(key, result)
    return result
  }
  return run
}

export const clip = (series: readonly WatchSample[], from: number, to: number): WatchSample[] =>
  series.filter(([time]) => time >= from && time <= to)
export const steady = (value: number, end: number): WatchSample[] => [
  [-24, value],
  [end, value],
]
export const reading = (series: readonly WatchSample[], time: number) => valueAt(series, time)
