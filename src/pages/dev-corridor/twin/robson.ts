/** McBride, three times: the public route on a made-up day, the 2021 laser scan, and the Teare Creek fire of 2023. */
import { crossingShare, valueAt, type WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import { nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import type { FireHistory, Sample } from '../surveys'
import type { RawForecast } from './forecast'
import { route } from '../mcbride'
import { fireActions } from './actions'
import {
  at,
  brief,
  crossingWords,
  dryFuel,
  ensemble,
  fronts,
  gust,
  HOUR,
  moistureOf,
  recordedFire,
  routeBox,
  station,
  type RawStation,
  type Run,
} from './build'
import { type Intervention, type Point, type TwinCondition, type TwinSite } from './model'
import { bearingToLine, clip, frontDistance } from './models'
import { mcbride as hazards, scenarioConditions, scenarioFire } from './scenario'
import { sources } from './sources'
import { poleSupports, simulatedSupports } from './supports'
import type { TallTreeData } from './tallTrees'

export interface RobsonData {
  sample: Sample
  history: FireHistory
  tallTrees?: TallTreeData
  robson: Record<'2021' | '2023' | '2025', RawStation>
  forecast: Record<TwinSite['id'], RawForecast>
}
const region = 'Robson Valley'
const lineOf = (asset: string): TwinSite['lines'][number] => ({
  id: 'mcbride',
  name: 'Transmission line',
  kind: 'power',
  path: route,
  asset,
  supports: simulatedSupports(route),
})

export function mcbride(data: RobsonData): TwinSite {
  const now = at('2025-08-14T13:00Z')
  const weather = station(data.robson['2025'], now, data.forecast.mcbride)
  const end = Math.floor(weather.temp[weather.temp.length - 1][0])
  const line = lineOf('mcbride-line')
  const conditions = scenarioConditions('mcbride', 'mcbride-line', 'McBride line', line.supports!, hazards, end)
  return {
    id: 'mcbride',
    region,
    name: 'McBride line',
    now,
    end,
    zone: 'PDT',
    aoi: routeBox(route, 2600),
    center: [-120.235, 53.33],
    zoom: 10.6,
    bearing: 28,
    lines: [line],
    river: [],
    stations: [weather],
    conditions: [
      ...conditions,
      dryFuel('mcbride', 'mcbride-line', weather, [-120.4, 53.398], moistureOf(weather, -30, end)),
    ],
    story: 'A made-up day of alarms on a real route, with the weather of 14 August 2025',
    fire: scenarioFire(conditions[0]),
    incidents: [],
  }
}

export function scan2021(data: RobsonData): TwinSite {
  const now = at('2021-07-29T19:00Z')
  const weather = station(data.robson['2021'], now, data.forecast['mcbride-2021'])
  const end = Math.floor(weather.temp[weather.temp.length - 1][0])
  const supports = poleSupports(data.sample, data.tallTrees?.['mcbride-2021'])
  const path = supports.route.map((support) => support.point)
  return {
    id: 'mcbride-2021',
    region,
    name: 'LiDAR spans, 2021',
    now,
    end,
    zone: 'PDT',
    aoi: routeBox(path, 300),
    center: path[2],
    zoom: 15.4,
    bearing: 25,
    lines: [
      { id: 'scanned-line', name: 'Scanned line', kind: 'power', path, asset: 'scanned-line', supports },
      { id: 'mcbride', name: 'Public route', kind: 'power', path: route },
    ],
    river: [],
    stations: [weather],
    conditions: [
      dryFuel('mcbride-2021', 'scanned-line', weather, path[1], moistureOf(weather, -40, end)),
      gust('mcbride-2021', 'scanned-line', weather, path[3], end),
    ],
    story: 'Five poles and three wires, as a laser scan found them in July 2021',
    incidents: [],
  }
}

export function teareCreek(data: RobsonData): TwinSite {
  const now = at('2023-05-05T22:00Z')
  const weather = station(data.robson['2023'], now, data.forecast['mcbride-2023'])
  const end = 150
  const { history } = data
  const passes = history.passes.map((pass) => ({
    time: (at(`${pass.time.replace(' ', 'T')}Z`) - now) / HOUR,
    satellite: `${pass.satellite}, ${pass.sensor}`,
    // The archive for this fire was kept without its fire power, so every hotspot counts the same.
    points: pass.points.map(([lng, lat]): [number, number, number] => [lng, lat, 12]),
  }))
  const pointsAt = (time: number) =>
    passes.filter((pass) => pass.time <= time && pass.time > time - 36).flatMap((pass) => pass.points)
  const burning = pointsAt(0).map(([lng, lat]): Point => [lng, lat])
  const nearest = (points: readonly [number, number, number][]) =>
    points
      .map(([lng, lat]) => ({ ...nearestOnLine([lng, lat], route), at: [lng, lat] as Point }))
      .reduce((a, b) => (b.distance < a.distance ? b : a))
  // The closest any pass had come by then.
  let least = Infinity
  const seen = passes.map((pass): WatchSample => {
    least = Math.min(least, nearest(pass.points).distance)
    return [pass.time, least / 1000]
  })
  const simulate = (items: readonly Intervention[]): Run =>
    ensemble(
      (variant) => [...clip(seen, -40, -0.05), ...frontDistance(burning, route, weather, items, variant, 72)],
      weather,
    )
  const { series, members } = simulate([])
  const rule = { direction: 'below', high: 0.5, medium: 2 } as const
  const when = crossingWords({ series, rule })
  const km = valueAt(series, 0)
  const hit = nearest(pointsAt(0))
  const place = `McBride line, km ${Math.round(hit.along / 1000)}`
  const fire: TwinCondition = {
    id: 'fire-teare-creek',
    site: 'mcbride-2023',
    asset: 'mcbride-2023-line',
    kind: 'fire',
    name: 'Wildfire',
    place,
    point: hit.at,
    unit: 'km',
    digits: 1,
    metric: 'front_mcbride',
    readingOf: 'front to the line',
    rule,
    thresholdLabel: 'High risk at 0.5 km',
    provenance: 'Measured',
    series,
    members,
    recorded: { series: seen, label: 'Nearest hotspot recorded' },
    consequence: 0.6,
    confidence: 2,
    about: `Two passes on 5 May 2023 saw ${pointsAt(0).length} hotspots, the nearest ${km.toFixed(1)} km from the line. The outlook grows them with the Canadian fire equations and the weather forecast that day for Blue River, 140 km south, the nearest station with a full record.`,
    impact: {
      title: 'The line runs along the foot of the fire',
      text: `The final edge covers ${history.area.toLocaleString('en-CA')} ha and comes down to the line. Nothing on record says the line was damaged.`,
    },
    drivers: [
      {
        label: 'Warm, dry spring air',
        share: 55,
        now: `${valueAt(weather.temp, 0).toFixed(0)} °C, ${valueAt(weather.humidity, 0).toFixed(0)}%`,
      },
      { label: 'Wind', share: 45, now: `${valueAt(weather.wind, 0).toFixed(0)} km/h at Blue River` },
    ],
    recommendation: {
      Operations: `Be ready to take the line out of service. ${fronts(0.5, when)}`,
      Geohazards: 'Check each satellite pass against the outlook as it comes in.',
      'Land and legal': 'Agree access from Highway 16 with the evacuation in mind.',
    },
    sources: [sources.hotspots, sources.teareCreek, sources.weather, sources.forecast, sources.transmission],
    actions: fireActions({
      asset: 'the McBride line',
      place: `km ${Math.round(hit.along / 1000)}`,
      reading: `Front ${km.toFixed(1)} km from the line`,
      when,
      checks: [
        `Satellite hotspots so far: ${pointsAt(0).length}`,
        `Nearest to the line: ${km.toFixed(1)} km`,
        `Outlook: 0.5 km ${brief(when)}`,
        `Runs that reach 0.5 km inside a day: ${Math.round(crossingShare(members, rule, 0, 24) * 100)}%`,
      ],
    }),
    simulate,
  }
  return {
    id: 'mcbride-2023',
    region,
    name: 'Teare Creek fire, 2023',
    now,
    end,
    zone: 'PDT',
    aoi: routeBox(
      [
        [-120.2, 53.27],
        [-120.03, 53.345],
      ],
      1500,
    ),
    center: [-120.102, 53.308],
    zoom: 11.6,
    bearing: -12,
    lines: [lineOf('mcbride-2023-line')],
    river: [],
    stations: [weather],
    conditions: [
      fire,
      dryFuel('mcbride-2023', 'mcbride-2023-line', weather, [-120.18, 53.314], moistureOf(weather, -40, end)),
      gust('mcbride-2023', 'mcbride-2023-line', weather, [-120.05, 53.2645], end),
    ],
    story: 'The fire above McBride on 5 May 2023, an hour after the first satellite pass',
    fire: {
      pointsAt,
      ...recordedFire(pointsAt, weather, bearingToLine(burning, route)),
      danger: [],
      passes: passes.map(({ time, satellite, points }) => ({ time, satellite, count: points.length })),
      perimeter: {
        rings: history.geometry.coordinates.map(([ring]) => ring as Point[]),
        label: 'Final edge, 12 May 2023',
        shown: true,
      },
    },
    incidents: [],
  }
}
