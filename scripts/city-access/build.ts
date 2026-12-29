/**
 * Builds a city's access figures and the order its proposed cycle links help most in.
 *
 *   npm run city-access:build                  every city in cities/
 *   npm run city-access:build -- prince-george
 *
 * The method, its limits and how to add a city: docs/city-access.md.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cityAreaMeasures } from '../../src/lib/cityAccess/areaMeasures'
import { EVERYDAY } from '../../src/lib/cityAccess/need'
import { meanShare } from '../../src/lib/cityAccess/jobs'
import { rangesOver } from '../../src/lib/cityAccess/ranges'
import { shareAmongFirst } from '../../src/lib/cityAccess/testRuns'
import {
  SEASONS,
  type CityAccess,
  type CityBuses,
  type CityJobs,
  type LonLat,
  type Season,
  type Service,
  type ShareRange,
} from '../../src/lib/cityAccess/types'
import { mulberry32 } from '../../src/lib/trees/treeModel'
import { usualRiding } from './cycling'
import { readJson, root, type CityConfig } from './inputs'
import { cityModel, rings, round, usualPace, type Assumed, type Pace } from './model'
import { workOut } from './workers'
import { cityJobs, type Workplaces } from './workplaces'

const out = join(root, 'public/data/city-access')

/** The usual assumptions, then as many other sets as the city asks for, the same every build. */
function assumptions(config: CityConfig, links: number): Assumed[] {
  const { tests } = config
  const usual: Assumed = {
    riding: usualRiding(config),
    rideMinutes: config.links.rideMinutes,
    weight: {},
    instead: {},
    cost: new Array<number>(links).fill(1),
  }
  const random = mulberry32(1)
  const between = ([low, high]: [number, number]) => low + random() * (high - low)
  const bell = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
  const others = Array.from(
    { length: tests.runs },
    (): Assumed => ({
      riding: {
        kmh: between(tests.cycleKmh),
        climbSecondsPerMetre: between(tests.climbSecondsPerMetre),
        calmStress: between(tests.calmStress),
        crossings: between(tests.crossings),
        season: 'usual',
      },
      rideMinutes: between(tests.rideMinutes),
      weight: Object.fromEntries(config.services.map(({ id }) => [id, between(tests.serviceWeight)])),
      instead: Object.fromEntries(Object.entries(tests.instead).filter(() => random() < 0.5)),
      cost: usual.cost.map(() => Math.exp(tests.costSpread * bell())),
      most: tests.first,
    }),
  )
  return [usual, ...others]
}

/** Other speeds, waits and snow to work the shares out with, the same in both seasons. */
function otherPaces({ tests }: CityConfig): Omit<Pace, 'season'>[] {
  const random = mulberry32(2)
  const between = ([low, high]: [number, number]) => low + random() * (high - low)
  return Array.from({ length: tests.shares.runs }, () => ({
    walkKmh: between(tests.shares.walkKmh),
    riding: {
      kmh: between(tests.cycleKmh),
      climbSecondsPerMetre: between(tests.climbSecondsPerMetre),
      calmStress: between(tests.calmStress),
      crossings: between(tests.crossings),
      snow: between(tests.shares.snow),
    },
    everyMinutes: tests.shares.everyMinutes,
  }))
}

/** Workplaces drawn together, about 250 m apart, at the middle of their jobs. */
function drawnTogether(places: Workplaces): CityJobs['sites'] {
  const cells = new Map<string, { lon: number; lat: number; jobs: number }>()
  for (const { point, jobs } of places) {
    const key = `${Math.floor(point[0] / 0.004)} ${Math.floor(point[1] / 0.0024)}`
    const cell = cells.get(key) ?? { lon: 0, lat: 0, jobs: 0 }
    cells.set(key, { lon: cell.lon + point[0] * jobs, lat: cell.lat + point[1] * jobs, jobs: cell.jobs + jobs })
  }
  return [...cells.values()]
    .map(({ lon, lat, jobs }) => ({
      point: [round(lon / jobs, 4), round(lat / jobs, 4)] as LonLat,
      jobs: Math.round(jobs),
    }))
    .filter(({ jobs }) => jobs > 0)
    .sort((a, b) => b.jobs - a.jobs)
}

type Riders = Omit<CityBuses, 'routes'> & { routes: Omit<CityBuses['routes'][number], 'trips'>[] }

/** Who rode each route, beside how often it runs now. */
function ridership(config: CityConfig, transit: ReturnType<typeof cityModel>['transit']): CityBuses {
  const { source, url, when, year, stops, routes } = readJson<Riders>(config.inputs.buses)
  const now = new Map<string, number>()
  for (const { pattern } of transit.trips) {
    const { number } = transit.routes[transit.patterns[pattern].route]
    now.set(number, (now.get(number) ?? 0) + 1)
  }
  return {
    source,
    url,
    when,
    year,
    stops,
    routes: routes.map((route) => ({ ...route, trips: now.get(route.number) ?? 0 })),
  }
}

async function buildCity(config: CityConfig) {
  const started = Date.now()
  console.log(config.name)
  const { transit, blocks, middles, areaOf, groups, places, zones, counts, quintile, busesAnHour, links, rideNetwork } =
    cityModel(config, (line) => console.log(`  ${line}`))
  const { tests } = config
  const { census, places: workplaces } = cityJobs(config, (line) => console.log(`  ${line}`))
  const paces = otherPaces(config)
  const {
    times,
    jobs: jobRuns,
    orders,
  } = await workOut(
    config,
    [
      ...SEASONS.map((season) => usualPace(config, season)),
      ...SEASONS.flatMap((season) => paces.map((pace) => ({ ...pace, season }))),
    ],
    assumptions(config, links.length),
  )
  const published: Service[] = config.services.map((service, i) => ({
    id: service.id,
    label: service.label,
    noun: service.noun,
    standard: service.standard,
    window: service.window,
    who: service.who,
    ...(service.everyday && { everyday: true }),
    places: places[i].map(({ name, point }) => ({ name, point: [round(point[0], 5), round(point[1], 5)] })),
    ...(zones[i] && { zone: zones[i] }),
    times: { usual: times[0][i], winter: times[1][i] },
  }))
  const [usual, ...runs] = orders
  const goals = config.goals.map(({ id, label, description }, i) => {
    const held = shareAmongFirst(
      runs.map((run) => run[i].steps),
      links.length,
      tests.first,
    )
    return {
      id,
      label,
      description,
      share: round(usual[i].share, 4),
      steps: usual[i].steps.map((step) => ({
        link: step.link,
        km: round(step.km, 2),
        gain: round(step.gain),
        people: Math.round(step.people),
        share: round(step.share, 4),
        held: round(held[step.link], 2),
        ...(step.with !== undefined && { with: step.with }),
      })),
    }
  })

  const corners = blocks.flatMap((block) => rings(block).flat()) as LonLat[]
  const bound = (axis: 0 | 1, pick: (a: number, b: number) => number) =>
    round(
      corners.reduce((best, corner) => pick(best, corner[axis]), corners[0][axis]),
      4,
    )
  const totalJobs = workplaces.reduce((sum, { jobs }) => sum + jobs, 0)
  /** The least and most of the average share over a season's runs, by limit and by ways that count. */
  const jobRange = (season: Season): ShareRange[][] => {
    const i = SEASONS.indexOf(season)
    const from = SEASONS.length + i * paces.length
    const runs = [jobRuns[i], ...jobRuns.slice(from, from + paces.length)]
    return jobRuns[i].map((modes, l) =>
      modes.map((_, m): ShareRange => {
        const shares = runs.map((run) => meanShare(run[l][m], counts.everyone, totalJobs)!)
        return [round(Math.min(...shares), 3), round(Math.max(...shares), 3)]
      }),
    )
  }
  const city: CityAccess = {
    schema: 'city-access-v1',
    city: config.id,
    name: config.name,
    built: {
      release: config.release,
      timetable: transit.meta.referenceDate,
      streets: config.labels.streets,
      census: config.labels.census,
      links: config.labels.links,
      crashes: config.labels.crashes,
      windows: { peak: config.windows.peak.join('–'), offpeak: config.windows.offpeak.join('–') },
      walkKmh: config.walk.kmh,
      winterWalkKmh: round(config.walk.kmh * config.winter.walk.cleared, 2),
      cycleKmh: config.cycle.kmh,
      climbSecondsPerMetre: config.cycle.climbSecondsPerMetre,
      limitMinutes: config.limitMinutes,
      tests: { runs: tests.runs, first: tests.first },
      shareRuns: tests.shares.runs,
    },
    bbox: [bound(0, Math.min), bound(1, Math.min), bound(0, Math.max), bound(1, Math.max)],
    services: published,
    blocks: {
      id: blocks.map((block) => String(block.properties!.id)),
      area: middles.map(areaOf),
      people: counts.everyone,
      elementary: counts.elementary,
      secondary: counts.secondary,
      quintile,
      busesAnHour,
      center: middles.map(([lon, lat]) => [round(lon, 5), round(lat, 5)]),
    },
    groups,
    ranges: { usual: {}, winter: {} },
    links: { links: links.map(({ id, name, km, crashes }) => ({ id, name, km, crashes })), goals },
    jobs: {
      source: census.source,
      url: census.url,
      total: Math.round(totalJobs),
      limits: config.jobs.limits,
      reached: { usual: jobRuns[0], winter: jobRuns[1] },
      ranges: { usual: jobRange('usual'), winter: jobRange('winter') },
      sites: drawnTogether(workplaces),
      commute: census.commute,
    },
    buses: ridership(config, transit),
  }
  SEASONS.forEach((season, i) => {
    const from = SEASONS.length + i * paces.length
    city.ranges[season] = rangesOver(
      city,
      [EVERYDAY, ...published.map(({ id }) => id)],
      season,
      times.slice(from, from + paces.length),
    )
  })
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, `${config.id}-rides.json`), `${JSON.stringify(rideNetwork())}\n`)
  writeFileSync(join(out, `${config.id}.json`), `${JSON.stringify(city)}\n`)
  writeFileSync(join(out, `${config.id}-areas.json`), `${JSON.stringify(cityAreaMeasures(city))}\n`)
  const trim = (value: unknown): unknown =>
    typeof value === 'number' ? round(value, 5) : Array.isArray(value) ? value.map(trim) : value
  const collection = (features: { id: number; geometry: object }[]) =>
    `${JSON.stringify({
      type: 'FeatureCollection',
      features: features.map(({ id, geometry }) => ({ type: 'Feature', id, properties: { id }, geometry })),
    })}\n`
  writeFileSync(
    join(out, `${config.id}-blocks.geojson`),
    collection(
      blocks.map(({ geometry }, id) => ({
        id,
        geometry: { type: geometry.type, coordinates: trim(geometry.coordinates) },
      })),
    ),
  )
  writeFileSync(
    join(out, `${config.id}-links.geojson`),
    collection(links.map(({ line }, id) => ({ id, geometry: { type: 'LineString', coordinates: trim(line) } }))),
  )
  console.log(`  written in ${round((Date.now() - started) / 1000)} s`)
}

const cities = join(import.meta.dirname, 'cities')
const wanted = process.argv.slice(2)
for (const file of readdirSync(cities).filter((name) => name.endsWith('.json')))
  if (!wanted.length || wanted.includes(file.replace('.json', '')))
    await buildCity(JSON.parse(readFileSync(join(cities, file), 'utf8')) as CityConfig)
