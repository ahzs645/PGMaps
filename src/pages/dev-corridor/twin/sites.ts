import { crossingShare, crossingTime, valueAt, type WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import {
  lineLength,
  metresBetween,
  nearestOnLine,
  pointOnBearing,
  stationAlong,
} from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { fireOutline } from '@pgmaps/geo-toolkit/calculations/fire-spread'
import { diggingActions, fireActions, riverActions, ruptureActions, slopeActions, vegetationActions } from './actions'
import {
  bankLeft,
  clip,
  dayRain,
  fitCatchment,
  frontDistance,
  hoursOf,
  riverFlow,
  slopeSeries,
  soilWater,
  steady,
  bearingToLine,
  fireRows,
  variants,
  windSeries,
} from './models'
import {
  inHours,
  type Evidence,
  type Intervention,
  type Point,
  type Station,
  type TwinAsset,
  type TwinCondition,
  type TwinSite,
} from './model'
import { sources } from './sources'
import { equilibriumMoisture } from '@pgmaps/geo-toolkit/calculations/fire-spread'

interface RawStation {
  station: string
  id: string
  point: Point
  hours: (number | null)[][]
}
interface RawIncident {
  id: string
  point: Point
  reported: string
  company: string
  what: string
  why: string
  pipeM: number
  riverM?: number
  km?: number
}
interface RawContravention {
  id: string
  point: Point
  submitted: string
  work: string
  distanceM: number
  depthM: number
  coverM: number
  consent: string
  locate: string
  found: string
}
interface RawLine {
  id: string
  path: Point[]
}
export interface TwinData {
  shuswap: {
    aoi: Point[]
    perimeter: Point[]
    lines: RawLine[]
    approach: Record<string, [number, number, number, number][]>
    passes: {
      t: number
      fire: { fwi: number; ros: number; ffmc: number; isi: number }
      points: [number, number, number][]
    }[]
    weather: RawStation[]
  }
  coldwater: {
    aoi: Point[]
    lines: RawLine[]
    power: Point[][]
    river: Point[][]
    clearance: Record<string, [number, number][]>
    slopes: Record<string, [number, number, number[]][]>
    incidents: RawIncident[]
    contraventions: RawContravention[]
    gauge: { id: string; name: string; point: Point }
    flow: [string, number][]
    peaks: [string, number][]
    weather: RawStation[]
  }
  shelley: {
    aoi: Point[]
    lines: RawLine[]
    incidents: RawIncident[]
    contraventions: RawContravention[]
    weather: RawStation[]
    weather2024: RawStation[]
  }
  /** The surveyed line west of Prince George, from the earlier LiDAR study. */
  study: {
    nodes: { point: Point }[]
    spans: { gaps: ({ t: number; band: number; gap: number; z: number } | null)[] }[]
  }
  images: Record<string, string>
}

const HOUR = 3_600_000
const at = (iso: string) => Date.parse(iso)

function station(raw: RawStation, now: number): Station {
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

type Run = { series: WatchSample[]; members: WatchSample[][] }
/** Runs a model for the record and for every variant of it. */
const ensemble = (run: (variant: (typeof variants)[number]) => WatchSample[]): Run => {
  const [series, ...members] = variants.map(run)
  return { series, members }
}
const still = (value: number, end: number) => (): Run => ({ series: steady(value, end), members: [] })
export function crossingWords(condition: Pick<TwinCondition, 'series' | 'rule'>, from = 0): string {
  const time = crossingTime(condition.series, condition.rule.high, condition.rule.direction, from)
  return time === null
    ? 'not passed in this outlook'
    : time <= from + 0.05
      ? 'already passed'
      : `passed ${inHours(time)}`
}

function shuswap(data: TwinData): TwinSite {
  const raw = data.shuswap
  const now = at('2023-08-15T22:00Z')
  const minute = now / 60_000
  const stations = raw.weather.map((item) => station(item, now))
  const [kamloops] = stations
  const end = 168
  const hourOf = (t: number) => (t - minute) / 60
  const pointsAt = (time: number) => {
    const t = minute + time * 60
    return raw.passes.filter((pass) => pass.t <= t && pass.t > t - 36 * 60).flatMap((pass) => pass.points)
  }
  const burning = pointsAt(0).map(([lng, lat]): Point => [lng, lat])
  const line = (id: string) => raw.lines.find((item) => item.id === id)!.path
  const outlines = new Map<string, Point[]>()
  const toLine = bearingToLine(burning, line('5L072'))

  const front = (id: string, name: string, others: string, consequence: number): TwinCondition => {
    const path = line(id)
    const seen = raw.approach[id].map(([t, metres]): WatchSample => [hourOf(t), metres / 1000])
    const past = seen.filter(([time]) => time <= 0)
    const simulate = (items: readonly Intervention[]): Run =>
      ensemble((variant) => [...clip(past, -40, -0.5), ...frontDistance(burning, path, kamloops, items, variant, 72)])
    const run = simulate([])
    const base = {
      series: run.series,
      rule: { direction: 'below', high: 1.5, medium: 8 } as const,
    }
    const nowKm = valueAt(run.series, 0)
    const hit = [...raw.approach[id]].reverse().find(([t]) => t <= minute)!
    const when = crossingWords(base)
    const reached = seen.find(([, km]) => km < 0.1)
    const near = seen.find(([, km]) => km <= 1.5)
    const perHour = (() => {
      const from = valueAt(past, -40)
      return Math.max(1, ((from - nowKm) / 40) * 1000)
    })()
    const place = nearestOnLine([hit[2], hit[3]], path)
    const kmAlong = Math.round(place.along / 1000)
    return {
      id: `fire-${id.toLowerCase()}`,
      site: 'shuswap',
      asset: id,
      kind: 'fire',
      name: 'Wildfire',
      place: `${name}, km ${kmAlong}`,
      point: [hit[2], hit[3]],
      unit: 'km',
      digits: 1,
      metric: `front_${id.toLowerCase()}`,
      readingOf: 'front to the line',
      ...base,
      thresholdLabel: 'High risk at 1.5 km',
      provenance: 'Measured',
      members: run.members,
      recorded: { series: seen, label: 'Nearest hotspot recorded' },
      consequence,
      confidence: 3,
      about: `The Bush Creek East fire is ${nowKm.toFixed(1)} km from ${name}. It closed ${Math.round(perHour)} m an hour over the last day and a half. The outlook grows every detection of the last 36 h with the Canadian fire behaviour equations and the wind recorded at Kamloops.`,
      impact: {
        title: others,
        text: 'Smoke and flame can flash a line over long before poles burn. Losing both circuits at once is the case to plan for.',
      },
      drivers: [
        {
          label: 'Wind',
          share: 45,
          now: `${valueAt(kamloops.wind, 5).toFixed(0)} km/h ${inHours(5)}`,
        },
        { label: 'Fuel moisture', share: 35, now: `${equilibriumMoisture(39, 15).toFixed(1)}% in fine fuel` },
        { label: 'Slope and fuel type', share: 20, now: 'C-7, open dry forest' },
      ],
      recommendation: {
        Operations: `Plan for ${id} out of service. The front passes 1.5 km ${when.replace('passed ', '')} in the outlook.`,
        Geohazards: 'Send a drone along the upwind side and check the front against the satellite passes.',
        'Land and legal': 'Agree access south of the line for a staging area before roads close.',
      },
      outcome: `${near ? `The first hotspot inside 1.5 km was recorded ${hoursLater(near[0])}` : 'No hotspot came inside 1.5 km'}${reached ? `, and one within 100 m of the line ${hoursLater(reached[0])}` : ''}. The final perimeter crosses the line.`,
      sources: [sources.hotspots, sources.weather, sources.transmission, sources.perimeter],
      evidence: {
        before: data.images['fire-before'],
        after: data.images['fire-after'],
        beforeCaption: 'Sentinel-2, 16 July 2023',
        afterCaption: 'Sentinel-2, 9 September 2023',
        note: 'The second picture was taken after the replay ends.',
      },
      actions: fireActions({
        asset: id,
        place: `km ${kmAlong}`,
        reading: `Front ${nowKm.toFixed(1)} km from the line`,
        when,
        checks: [
          `Satellite hotspots, last 36 h: ${pointsAt(0).length} detections`,
          `Nearest detection to ${id}: ${nowKm.toFixed(1)} km`,
          `Kamloops weather: ${valueAt(kamloops.temp, 0).toFixed(0)} °C, ${valueAt(kamloops.humidity, 0).toFixed(0)}% humidity`,
          `Outlook: 1.5 km ${when}`,
        ],
      }),
      simulate,
    }
  }
  const moisture = (items: readonly Intervention[]): WatchSample[] =>
    hoursOf(kamloops, -30, end).map((hour) => {
      const wet = items.some((item) => item.kind === 'rain' && hour.time >= item.at && hour.time < item.at + 24)
      return [hour.time, equilibriumMoisture(hour.temperature, wet ? 95 : hour.humidity)]
    })
  const fuel: TwinCondition = {
    ...dryFuel('shuswap', '1L209', kamloops, [-119.62, 50.86], moisture),
    place: 'Adams Lake',
  }
  const wind = gust('shuswap', '5L072', kamloops, [-119.52, 50.965], end)
  const fires = raw.passes.map((pass) => ({ time: hourOf(pass.t), ...pass.fire }))
  return {
    id: 'shuswap',
    region: 'North Shuswap',
    name: 'Adams Lake',
    now,
    end,
    zone: 'PDT',
    aoi: raw.aoi,
    center: [-119.53, 50.94],
    zoom: 10.6,
    bearing: 24,
    lines: raw.lines.map((item) => ({
      id: item.id,
      name: item.id,
      kind: 'power',
      path: item.path,
      asset: item.id === '5L071' ? '5L072' : item.id,
    })),
    river: [],
    stations,
    conditions: [
      front('5L072', '5L071 and 5L072', 'Two 500 kV circuits share this route', 0.95),
      front('1L209', '1L209', 'The 138 kV supply to Salmon Arm', 0.6),
      fuel,
      wind,
    ],
    story: 'Bush Creek East wildfire, two days before it crossed the lines',
    fire: {
      pointsAt,
      outlineAt(time, items = []) {
        const hour = Math.max(0, Math.min(72, Math.round(time * 2) / 2))
        const key = `${time <= 0 ? Math.round(time) : hour}:${items.map((item) => item.kind + item.at.toFixed(1)).join()}`
        let ring = outlines.get(key)
        if (!ring) {
          if (time <= 0)
            ring = fireOutline(
              pointsAt(time).map(([lng, lat]): Point => [lng, lat]),
              [250],
            )
          else {
            const rows = fireRows(kamloops, items, variants[0], toLine, 73)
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
      },
      danger: fires,
      passes: fires.map(({ time }) => time),
      perimeter: raw.perimeter,
    },
    incidents: [],
  }
}

const hoursLater = (time: number) => (time < 0 ? 'before this moment' : `${inHours(time).replace('in ', '')} later`)

function dryFuel(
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
    outcome: 'The air dried and recovered with each day; see the recorded curve on the weather page.',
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

function gust(site: TwinSite['id'], asset: string, weather: Station, point: Point, end: number): TwinCondition {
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
    outcome: `${peak[1].toFixed(0)} km/h was the strongest hour recorded in the next two days.`,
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

function coldwater(data: TwinData): TwinSite {
  const raw = data.coldwater
  const now = at('2021-11-14T20:00Z')
  const end = 155
  const stations = raw.weather.map((item) => station(item, now))
  const [hope] = stations
  // 14 November runs from 12 h before now to 12 h after it, local time.
  const catchment = fitCatchment(
    hope,
    { base: 3, keep: 26, loss: 1 },
    [-12, 12],
    raw.flow.find(([day]) => day === '2021-11-14')![1],
  )
  const flows = raw.flow
    .map(([day, value]): WatchSample => [(at(`${day}T20:00Z`) - now) / HOUR, value])
    .filter(([time]) => time >= -120 && time <= end)
  const record = Math.max(...raw.peaks.map(([, value]) => value))
  const sortedPeaks = raw.peaks.map(([, value]) => value).sort((a, b) => a - b)
  const typical = sortedPeaks[Math.floor(sortedPeaks.length / 2)]
  const flowRun = (items: readonly Intervention[]) =>
    ensemble((variant) => clip(riverFlow(hope, catchment, items, variant), -72, end))
  const flow = flowRun([])
  const flowNow = valueAt(flow.series, 0)
  const flowRule = { direction: 'above', high: record, medium: typical } as const
  const flowWhen = crossingWords({ series: flow.series, rule: flowRule })
  const peak = flow.series.reduce((a, b) => (b[1] > a[1] ? b : a))
  const lines: TwinSite['lines'] = [
    { id: 'trans-mountain', name: 'Trans Mountain', kind: 'pipe', path: raw.lines[0].path, asset: 'trans-mountain' },
    { id: 'westcoast', name: 'Westcoast 8AL1', kind: 'pipe', path: raw.lines[1].path, asset: 'westcoast' },
    ...raw.power.map((path, i): TwinSite['lines'][number] => ({
      id: `power-${i}`,
      name: 'Transmission line',
      kind: 'power',
      path,
    })),
  ]
  const river: TwinCondition = {
    id: 'river',
    site: 'coldwater',
    asset: 'trans-mountain',
    kind: 'river',
    name: 'River in flood',
    place: 'Coldwater River near Brookmere',
    point: raw.gauge.point,
    unit: 'm³/s',
    digits: 0,
    metric: 'flow',
    readingOf: 'river flow',
    rule: flowRule,
    thresholdLabel: `Record of ${record} m³/s`,
    provenance: 'Simulated',
    ...flow,
    recorded: { series: flows, label: 'Gauge, daily mean' },
    consequence: 0.7,
    confidence: 3,
    about: `Ten millimetres of rain an hour is falling on ground that is already wet. A one-tank rain model, set to match the gauge on 14 November, peaks at ${peak[1].toFixed(0)} m³/s ${inHours(peak[0])}. The highest peak in ${raw.peaks.length} years of record is ${record}.`,
    impact: {
      title: 'Both pipelines follow this river for 40 km',
      text: 'Past the record flow the banks move, and the ground over a pipe can go in hours.',
    },
    drivers: [
      { label: 'Rain on the mountains', share: 74, now: `${valueAt(dayRain(hope), 0).toFixed(0)} mm in 24 h at Hope` },
      { label: 'Wet ground', share: 26, now: 'store already full' },
    ],
    recommendation: {
      Operations: `Bring the pressure down now. The record flow is ${flowWhen} in the outlook.`,
      Geohazards: 'Watch every stretch where the river is within 30 m of a pipe.',
      'Land and legal': 'Warn the regulator that a precautionary shutdown is likely.',
    },
    outcome: `The gauge averaged ${raw.flow.find(([day]) => day === '2021-11-15')![1]} m³/s on 15 November, well over the earlier record. Trans Mountain had shut down as a precaution on the 14th and restarted on 5 December.`,
    sources: [sources.gauge, sources.weather, sources.floodUpdate],
    actions: riverActions({
      asset: 'Trans Mountain',
      place: 'the Brookmere gauge',
      reading: `River near ${flowNow.toFixed(0)} m³/s`,
      when: flowWhen,
      checks: [
        `Hope Airport: ${valueAt(dayRain(hope), 0).toFixed(0)} mm in the last 24 h`,
        `Rain model: ${flowNow.toFixed(0)} m³/s now, ${peak[1].toFixed(0)} at the peak`,
        `Gauge record: ${record} m³/s in ${raw.peaks.length} years of peaks`,
        `Outlook: the record is ${flowWhen}`,
      ],
    }),
    simulate: flowRun,
  }

  // One flood fixes the rate: the river took the 21 m at km 26 by the time the operator reported the exposure.
  const start = typical
  const measured = raw.incidents.find((item) => item.id === 'INC2021-174')!
  let rate = 0.05
  while (rate < 6 && 999 - valueAt(bankLeft(flow.series, 999, { start, rate }), 40) < measured.riverM!) rate += 0.05
  const erosion = (
    id: string,
    asset: string,
    name: string,
    incident: RawIncident,
    evidence: Evidence,
    consequence: number,
  ): TwinCondition => {
    const metres = incident.riverM!
    const simulate = (items: readonly Intervention[]) =>
      ensemble((variant) =>
        bankLeft(clip(riverFlow(hope, catchment, items, variant), -24, end), metres, { start, rate }, items, variant),
      )
    const run = simulate([])
    const rule = { direction: 'below', high: 3, medium: 25 } as const
    const when = crossingWords({ series: run.series, rule })
    const place = `${name}, km ${Math.round(incident.km!)}`
    return {
      id,
      site: 'coldwater',
      asset,
      kind: 'erosion',
      name: 'Bank erosion',
      place,
      point: incident.point,
      unit: 'm',
      digits: 0,
      metric: `bank_${asset === 'westcoast' ? 'westcoast' : 'trans_mountain'}`,
      readingOf: 'river to the pipe',
      rule,
      thresholdLabel: 'High risk at 3 m',
      provenance: 'Derived',
      ...run,
      consequence,
      confidence: 2,
      about: `The mapped river runs ${metres} m from this spot. Once the flow is past a typical yearly peak (${typical} m³/s) the bank goes with it. The rate is set so that this flood takes the 21 m that was lost at Trans Mountain km 26.`,
      impact: {
        title: 'The pipe could be left hanging in the flow',
        text: 'Rock and trees in the water can dent or break an exposed pipe, and there is no way to reach it until the river drops.',
      },
      drivers: [
        { label: 'River flow', share: 68, now: `${flowNow.toFixed(0)} m³/s and rising` },
        { label: 'Ground left', share: 32, now: `${metres} m to the pipe` },
      ],
      recommendation: {
        Operations: `Isolate this section. 3 m of cover is ${when.replace('passed', 'reached')} in the outlook.`,
        Geohazards: 'Fly both banks before dark and measure what is left.',
        'Land and legal': 'Line up emergency instream-work approval for rock.',
      },
      outcome: `Reported to the regulator as ${incident.id} on ${incident.reported}: ${incident.why.toLowerCase()}, operation beyond design limits. No release.`,
      sources: [sources.incidents, sources.river, sources.osm, sources.gauge],
      evidence,
      actions: riverActions({
        asset: name,
        place: `km ${Math.round(incident.km!)}`,
        reading: `${metres} m between river and pipe`,
        when,
        checks: [
          `River to this spot: ${metres} m on the Freshwater Atlas`,
          `Flow: ${flowNow.toFixed(0)} m³/s, a typical yearly peak is ${typical}`,
          `Outlook: 3 m ${when}`,
        ],
      }),
      simulate,
    }
  }

  const steepest = raw.slopes['trans-mountain'].reduce((a, b) => (b[1] > a[1] ? b : a))
  const slopePoint = stationAlong(raw.lines[0].path, steepest[0] * 1000).point
  const water = (items: readonly Intervention[], variant = variants[0]) => soilWater(stations, 75, items, variant)
  const slopeRun = (items: readonly Intervention[]) =>
    ensemble((variant) => clip(slopeSeries(steepest[1], water(items, variant), items, variant), -72, end))
  const slope = slopeRun([])
  const slopeRule = { direction: 'below', high: 1.1, medium: 1.3 } as const
  const slopeWhen = crossingWords({ series: slope.series, rule: slopeRule })
  const slopeCondition: TwinCondition = {
    id: 'slope',
    site: 'coldwater',
    asset: 'trans-mountain',
    kind: 'slope',
    name: 'Slope stability',
    place: `Trans Mountain, km ${Math.round(steepest[0])}`,
    point: slopePoint,
    unit: '',
    digits: 2,
    metric: 'safety',
    readingOf: 'factor of safety',
    rule: slopeRule,
    thresholdLabel: 'High risk at 1.10',
    provenance: 'Simulated',
    ...slope,
    consequence: 0.75,
    confidence: 1,
    about: `This is the steepest ground on the route: ${steepest[1].toFixed(0)}° over 60 m. Strength over load is ${valueAt(slope.series, 0).toFixed(2)} and falls as the pores fill. The soil is assumed, not tested: 2 m deep, 12 kPa of cohesion, 32° of friction.`,
    impact: {
      title: 'A slide here would drag the pipe downhill',
      text: 'Slow movement strains the welds; a fast slide can part them.',
    },
    drivers: [
      { label: 'Water in the soil', share: 66, now: `${(valueAt(water([]), 0) * 100).toFixed(0)}% of pores filled` },
      { label: 'Slope', share: 34, now: `${steepest[1].toFixed(0)}°` },
    ],
    recommendation: {
      Operations: 'Keep crews off the bench below the pipe.',
      Geohazards: `Look for cracks and seeps now. 1.10 is ${slopeWhen} in the outlook.`,
      'Land and legal': 'Close the right-of-way road below the slope.',
    },
    outcome:
      'No slide was reported at this spot. The regulator lists 15 flood-related reports along these pipes in the following five weeks.',
    sources: [sources.terrain, sources.weather],
    actions: slopeActions({
      asset: 'Trans Mountain',
      place: `km ${Math.round(steepest[0])}`,
      reading: `Factor of safety ${valueAt(slope.series, 0).toFixed(2)}`,
      when: slopeWhen,
      checks: [
        `Slope over 60 m: ${steepest[1].toFixed(0)}°`,
        `Soil water: ${(valueAt(water([]), 0) * 100).toFixed(0)}% of pores filled`,
        `Outlook: 1.10 ${slopeWhen}`,
      ],
    }),
    simulate: slopeRun,
  }
  const rainRun = (items: readonly Intervention[]) =>
    ensemble((variant) => clip(dayRain(hope, items, variant), -72, end))
  const rain = rainRun([])
  const wettest = rain.series.reduce((a, b) => (b[1] > a[1] ? b : a))
  const rainCondition: TwinCondition = {
    ...river,
    id: 'rain',
    kind: 'rain',
    name: 'Heavy rain',
    place: hope.name,
    point: [-121.0, 49.69],
    unit: 'mm',
    digits: 0,
    metric: 'rain_24h',
    readingOf: 'rain in 24 h',
    rule: { direction: 'above', high: 100, medium: 50 },
    thresholdLabel: 'High risk at 100 mm',
    provenance: 'Measured',
    ...rain,
    recorded: undefined,
    consequence: 0.5,
    confidence: 4,
    about: `An atmospheric river is over the Cascades. Hope Airport has had ${valueAt(rain.series, 0).toFixed(0)} mm in 24 h; the total peaks at ${wettest[1].toFixed(0)} mm ${inHours(wettest[0])}.`,
    drivers: [
      { label: 'Rain rate', share: 80, now: `${valueAt(hope.rain, 0).toFixed(0)} mm/h` },
      { label: 'Snow line', share: 20, now: `${valueAt(hope.temp, 0).toFixed(0)} °C at the airport` },
    ],
    outcome: `Hope Airport recorded ${Math.round(hope.rain.reduce((sum, [, value]) => sum + value, 0))} mm from 11 to 20 November.`,
    sources: [sources.weather],
    simulate: rainRun,
  }
  const image = (name: string, note: string): Evidence => ({
    before: data.images[`${name}-before`],
    after: data.images[`${name}-after`],
    beforeCaption: 'Sentinel-2, 29 June 2021',
    afterCaption: 'Sentinel-2, 26 June 2022',
    note,
  })
  const later = 'The second picture was taken after the replay ends.'
  const west = raw.incidents.find((item) => item.id === 'INC2021-179')!
  const dig = raw.contraventions.find((item) => item.id === 'DPR2021-243')!
  return {
    id: 'coldwater',
    region: 'Coldwater valley',
    name: 'Coldwater River',
    now,
    end,
    zone: 'PST',
    aoi: raw.aoi,
    center: [-120.94, 49.84],
    zoom: 10.9,
    bearing: -28,
    lines,
    river: raw.river,
    stations,
    conditions: [
      river,
      erosion('erosion-26', 'trans-mountain', 'Trans Mountain', measured, image('river', later), 0.92),
      erosion(
        'erosion-32',
        'westcoast',
        'Westcoast 8AL1',
        west,
        image('kingsvale', `${later} It is centred 2 km upstream of this spot.`),
        0.85,
      ),
      slopeCondition,
      rainCondition,
      digging('coldwater', 'westcoast', 'Westcoast 8AL1', dig, end, {
        before: data.images['digging-before'],
        after: data.images['digging-after'],
        beforeCaption: 'Sentinel-2, 29 June 2021',
        afterCaption: 'Sentinel-2, 19 October 2021',
        note: 'The report gives its position to 0.01°, about a kilometre, so these pictures may not show the dig itself.',
      }),
    ],
    story: 'The November 2021 atmospheric river, hours before the record flood',
    slopes: raw.slopes,
    clearance: raw.clearance,
    incidents: raw.incidents,
  }
}

function digging(
  site: TwinSite['id'],
  asset: string,
  name: string,
  report: RawContravention,
  end: number,
  evidence?: Evidence,
): TwinCondition {
  const permission =
    report.consent === 'Yes'
      ? 'The owner had given consent, but nobody asked for a locate'
      : 'There was no consent and no locate request'
  return {
    id: `digging-${report.id.toLowerCase()}`,
    site,
    asset,
    kind: 'digging',
    name: 'Irregular activity',
    place: `${name}, near ${report.point[1].toFixed(2)}, ${report.point[0].toFixed(2)}`,
    point: report.point,
    unit: 'm',
    digits: 0,
    metric: 'works',
    readingOf: 'works to the pipe',
    rule: { direction: 'below', high: 30, medium: 60 },
    thresholdLabel: 'Prescribed area, 30 m',
    provenance: 'Reported',
    series: steady(report.distanceM, end),
    members: [],
    likelihood: { value: 0.95, words: 'On record' },
    consequence: report.consent === 'Yes' ? 0.72 : 0.66,
    confidence: 4,
    about: `${report.work.replace('for the purpose of installing', 'to install')}, ${report.distanceM} m from the pipe. ${permission}. The dig is ${report.depthM} m deep and the pipe has ${report.coverM} m of cover, so it has not reached the pipe. It was found by ${report.found.toLowerCase()}.`,
    impact: {
      title: 'A struck pipe is the worst case',
      text: 'In Burnaby in 2007 an excavator broke an oil pipeline whose position was marked wrongly on the drawings. Locating the pipe first is what prevents it.',
    },
    drivers: [
      { label: 'Distance to the pipe', share: 60, now: `${report.distanceM} m, inside the 30 m area` },
      { label: 'No locate request', share: 40, now: report.id },
    ],
    recommendation: {
      Operations: 'Get someone on site, stop the work and mark the pipe.',
      Geohazards: 'Check the cut for drainage and slope before the next rain.',
      'Land and legal': `Serve a notice. ${permission}.`,
    },
    outcome: `Filed with the Canada Energy Regulator as ${report.id} on ${report.submitted}.`,
    sources: [sources.contraventions, sources.tsbBurnaby, sources.osm],
    evidence,
    actions: diggingActions({
      asset: name,
      place: `${report.point[1].toFixed(2)}, ${report.point[0].toFixed(2)}`,
      reading: `Works ${report.distanceM} m from the pipe`,
      when: 'already passed',
      checks: [
        `Report ${report.id}: ${report.distanceM} m from the centreline`,
        `Depth of the dig ${report.depthM} m, cover over the pipe ${report.coverM} m`,
        `Consent: ${report.consent.toLowerCase()}. Locate request: ${report.locate.toLowerCase()}`,
      ],
    }),
    simulate: still(report.distanceM, end),
  }
}

function shelley(data: TwinData): TwinSite {
  const raw = data.shelley
  const now = at('2018-10-10T01:00Z')
  const end = 77
  const rupture = raw.incidents[0]
  const broke = -36 / 60
  const series: WatchSample[] = [
    [-24, 0],
    [broke, 0],
    [broke, 0.01],
    [end, end - broke],
  ]
  const stations = raw.weather.map((item) => station(item, now))
  const power = raw.lines.filter((line) => line.id !== 'westcoast-north')
  const nearest = Math.min(...power.map((line) => nearestOnLine(rupture.point, line.path).distance))
  return {
    id: 'shelley',
    region: 'Prince George',
    name: 'Shelley',
    now,
    end,
    zone: 'PDT',
    aoi: raw.aoi,
    center: [-122.635, 54.0],
    zoom: 10.9,
    bearing: 32,
    lines: shelleyLines(raw.lines, 'westcoast-36'),
    river: [],
    stations,
    conditions: [
      {
        id: 'rupture',
        site: 'shelley',
        asset: 'westcoast-36',
        kind: 'rupture',
        name: 'Rupture and fire',
        place: 'Westcoast 36-inch loop, KP 29.8',
        point: rupture.point,
        unit: 'h',
        digits: 1,
        metric: 'since_rupture',
        readingOf: 'since the rupture',
        rule: { direction: 'above', high: 0.005 },
        thresholdLabel: 'Rupture at 17:24',
        provenance: 'Reported',
        series,
        members: [],
        likelihood: { value: 0.99, words: 'It has happened' },
        consequence: 0.98,
        confidence: 4,
        about:
          'The 36-inch gas loop broke and caught fire at about 17:24. The compressor stations either side were being shut in by 17:53. About 125 people within 2 km were moved out and nobody was hurt.',
        impact: {
          title: 'The 30-inch line beside it is shut in too',
          text: `Gas supply to much of the province runs through this right-of-way. The nearest transmission line is ${(nearest / 1000).toFixed(1)} km away.`,
        },
        drivers: [
          { label: 'Stress corrosion cracks', share: 80, now: 'on the outside of the pipe' },
          { label: 'Inspection put off', share: 20, now: 'per the TSB report' },
        ],
        recommendation: {
          Operations: 'Keep both lines isolated and let the gas burn off.',
          Geohazards: 'Hold drones until the airspace is released, then map the crater.',
          'Land and legal': 'Preserve the site for the Transportation Safety Board.',
        },
        outcome:
          'The TSB found stress corrosion cracks that had grown past the critical size. 3.98 million m³ of gas was released.',
        sources: [sources.tsbShelley, sources.incidents, sources.sentinel],
        evidence: {
          before: data.images['rupture-before'],
          after: data.images['rupture-after'],
          beforeCaption: 'Sentinel-2, 18 September 2018',
          afterCaption: 'Sentinel-2, 23 October 2018',
          note: 'The second picture was taken two weeks after the replay.',
        },
        actions: ruptureActions({
          asset: 'The 36-inch loop',
          place: 'KP 29.8, north-east of Prince George',
          reading: '36 min since the rupture',
          when: 'already passed',
          checks: [
            'TSB timeline: rupture 17:24, reported 17:29, stations shut from 17:53',
            'About 125 people live within 2 km',
            `Nearest transmission line: ${(nearest / 1000).toFixed(1)} km`,
          ],
        }),
        simulate: () => ({ series, members: [] }),
      },
    ],
    story: 'The Shelley pipeline rupture, 36 minutes in',
    incidents: raw.incidents,
  }
}
const shelleyLines = (lines: RawLine[], asset: string): TwinSite['lines'] =>
  lines.map((line) =>
    line.id === 'westcoast-north'
      ? { id: line.id, name: 'Westcoast gas lines', kind: 'pipe', path: line.path, asset }
      : { id: line.id, name: line.id, kind: 'power', path: line.path },
  )

const now2024 = at('2024-08-15T20:00Z')
function shelley2024(data: TwinData): TwinSite {
  const raw = data.shelley
  return {
    ...shelley(data),
    id: 'shelley-2024',
    name: 'Shelley, 2024',
    now: now2024,
    end: 155,
    lines: shelleyLines(raw.lines, 'westcoast-4al2'),
    stations: raw.weather2024.map((item) => station(item, now2024)),
    conditions: [digging('shelley-2024', 'westcoast-4al2', 'Westcoast 4AL2', raw.contraventions[0], 155)],
    story: 'A dig beside the pipe that an aerial patrol found',
  }
}

function beaverley(data: TwinData): TwinSite {
  const path = data.study.nodes.map((node) => node.point)
  const station2024 = data.shelley.weather2024.map((item) => station(item, now2024))
  const spans = data.study.spans.map((span, index) => ({
    index,
    gap: Math.min(...span.gaps.filter((gap) => gap !== null).map((gap) => gap.gap)),
  }))
  const tightest = spans.reduce((a, b) => (b.gap < a.gap ? b : a))
  const point = stationAlong(
    [path[tightest.index], path[tightest.index + 1]],
    metresBetween(path[tightest.index], path[tightest.index + 1]) / 2,
  ).point
  const middle = path[Math.floor(path.length / 2)]
  const simulate = (items: readonly Intervention[]): Run => {
    const trims = items.filter((item) => item.kind === 'trim').map((item) => item.at)
    const from = Math.min(...trims)
    return {
      series: trims.length
        ? [
            [-24, tightest.gap],
            [Math.max(-23, from), tightest.gap],
            [from + 7, tightest.gap + 4],
            [155, tightest.gap + 4],
          ]
        : steady(tightest.gap, 155),
      members: [],
    }
  }
  const place = `Span ${tightest.index + 1}, T-${tightest.index + 1} to T-${tightest.index + 2}`
  const moisture = (items: readonly Intervention[]): WatchSample[] =>
    hoursOf(station2024[0], -40, 155).map((hour) => [
      hour.time,
      equilibriumMoisture(
        hour.temperature,
        items.some((item) => item.kind === 'rain' && hour.time >= item.at && hour.time < item.at + 24)
          ? 95
          : hour.humidity,
      ),
    ])
  return {
    id: 'beaverley',
    region: 'Prince George',
    name: 'Beaverley line',
    now: now2024,
    end: 155,
    zone: 'PDT',
    // The route in a box 2 km wide on each side.
    aoi: routeBox(path, 2200),
    center: middle,
    zoom: 12.1,
    bearing: 32,
    lines: [{ id: 'beaverley', name: 'Transmission line', kind: 'power', path, asset: 'beaverley' }],
    river: [],
    stations: station2024,
    conditions: [
      {
        id: 'clearance',
        site: 'beaverley',
        asset: 'beaverley',
        kind: 'clearance',
        name: 'Vegetation clearance',
        place,
        point,
        unit: 'm',
        digits: 1,
        metric: 'clearance',
        readingOf: 'wire to the tallest tree',
        rule: { direction: 'below', high: 6, medium: 9 },
        thresholdLabel: 'High risk at 6 m',
        provenance: 'Measured',
        series: steady(tightest.gap, 155),
        members: [],
        likelihood: { value: 0.18, words: 'Unlikely this season' },
        consequence: 0.55,
        confidence: 3,
        about: `In the July 2024 scan the wire hangs ${tightest.gap.toFixed(1)} m above the tallest return under this span, the least of the ${spans.length} spans studied. The wire was fitted on one day; it sags further when it is hot or loaded.`,
        impact: {
          title: 'A tree inside the envelope can trip the line',
          text: 'The 6 m used here is an example. The owner sets the real clearance from the voltage and the conductor.',
        },
        drivers: [
          { label: 'Tree height', share: 70, now: 'aspen grows about half a metre a year' },
          { label: 'Wire sag', share: 30, now: 'fitted to the scan' },
        ],
        recommendation: {
          Operations: 'Put this span first in the next trimming cycle.',
          Geohazards: 'Rescan in two years, or after a wind storm.',
          'Land and legal': 'Agree access for one crew for one day.',
        },
        outcome: 'This is the latest scan; there is no later record.',
        sources: [sources.lidar, sources.osm],
        actions: vegetationActions({
          asset: 'Beaverley line',
          place,
          reading: `Least clearance ${tightest.gap.toFixed(1)} m`,
          when: '',
          checks: spans.map((span) => `Span ${span.index + 1}: ${span.gap.toFixed(1)} m`),
        }),
        simulate,
      },
      dryFuel('beaverley', 'beaverley', station2024[0], middle, moisture),
    ],
    story: 'The surveyed line west of Prince George',
    incidents: [],
  }
}

/** A box round a line, `margin` metres past its ends and sides, with cut corners. */
function routeBox(path: readonly Point[], margin: number): Point[] {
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

export interface Twin {
  sites: TwinSite[]
  assets: TwinAsset[]
}

export function buildTwin(data: TwinData): Twin {
  const sites = [shuswap(data), coldwater(data), shelley(data), shelley2024(data), beaverley(data)]
  const asset = (
    id: string,
    site: TwinSite['id'],
    name: string,
    operator: string,
    tags: string[],
    source: TwinAsset['source'],
    ring: number,
  ): TwinAsset => {
    const line = sites.find((item) => item.id === site)!.lines.find((item) => item.asset === id)!
    const worst = sites.find((item) => item.id === site)!.conditions.find((item) => item.asset === id)
    return {
      id,
      site,
      name,
      operator,
      kind: line.kind,
      km: lineLength(line.path) / 1000,
      point: worst?.point ?? stationAlong(line.path, lineLength(line.path) / 2).point,
      ring,
      tags,
      source,
    }
  }
  return {
    sites,
    assets: [
      asset('5L072', 'shuswap', '5L071 / 5L072', 'BC Hydro', ['500 kV', 'Mica to Nicola'], sources.transmission, 4000),
      asset(
        '1L209',
        'shuswap',
        '1L209',
        'BC Hydro',
        ['138 kV', 'Valleyview to Salmon Arm'],
        sources.transmission,
        4000,
      ),
      asset(
        'trans-mountain',
        'coldwater',
        'Trans Mountain',
        'Trans Mountain',
        ['Crude oil', '24 inch'],
        sources.osm,
        1200,
      ),
      asset(
        'westcoast',
        'coldwater',
        'Westcoast 8AL1',
        'Westcoast Energy',
        ['Natural gas', '30 inch'],
        sources.osm,
        1200,
      ),
      asset(
        'westcoast-36',
        'shelley',
        'Westcoast 36-inch loop',
        'Westcoast Energy',
        ['Natural gas', '36 inch'],
        sources.osm,
        2000,
      ),
      asset(
        'westcoast-4al2',
        'shelley-2024',
        'Westcoast 4AL2',
        'Westcoast Energy',
        ['Natural gas', '36 inch'],
        sources.osm,
        1200,
      ),
      asset(
        'beaverley',
        'beaverley',
        'Beaverley line',
        'Owner not recorded',
        ['Overhead line', 'Scanned July 2024'],
        sources.lidar,
        900,
      ),
    ],
  }
}

/** Likelihood that the threshold is passed inside a day of `time`, by counting runs. */
export function likelihoodAt(
  condition: Pick<TwinCondition, 'members' | 'series' | 'rule' | 'likelihood'>,
  time: number,
  hours = 24,
): number {
  if (condition.likelihood) return condition.likelihood.value
  const share = crossingShare(condition.members, condition.rule, time, time + hours)
  // A count of runs is never certainty.
  return Math.min(0.97, Math.max(0.02, share))
}
