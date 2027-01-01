import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import centroid from '@turf/centroid'
import type { Feature, MultiPolygon, Polygon } from 'geojson'
import { buildOrder } from '../../src/lib/cityAccess/buildOrder'
import { busScanner } from '../../src/lib/cityAccess/busTimes'
import { addCrossings } from '../../src/lib/cityAccess/crossings'
import { goalRides, type Home } from '../../src/lib/cityAccess/goalRides'
import { groupArcs, timesFrom, type Arc, type Arcs } from '../../src/lib/cityAccess/network'
import { MODES } from '../../src/lib/cityAccess/ranges'
import {
  UNREACHED,
  type LonLat,
  type Season,
  type RideNetwork,
  type Service,
  type ServiceTimes,
} from '../../src/lib/cityAccess/types'
import type { TransitData } from '../../src/pages/dev-transit/types'
import { readCycling, readLinks, usualRiding, type Riding } from './cycling'
import { metresBetween, metresToLine, PointIndex } from '../../src/lib/cityAccess/geo'
import { censusTable, findPlaces, readFeatures, readJson, type CityConfig } from './inputs'
import { cityStreets, crossingWaits } from './streets'
import { cityJobs } from './workplaces'

type Area = Feature<Polygon | MultiPolygon>

type Seed = [node: number, seconds: number]

/** One set of assumptions to order the links by. */
export type Assumed = {
  riding: Riding
  rideMinutes: number
  /** How much a service counts, 1 where it is not named. */
  weight: Record<string, number>
  /** A service counted in place of another. */
  instead: Record<string, string>
  /** Each link's cost a kilometre beside the others. */
  cost: number[]
  most?: number
}

/** One set of assumptions to work the times out with. */
export type Pace = {
  season: Season
  walkKmh: number
  riding: Omit<Riding, 'season'>
  /** Leave every this many minutes. */
  everyMinutes: number
}
export const usualPace = (config: CityConfig, season: Season): Pace => ({
  season,
  walkKmh: config.walk.kmh,
  riding: usualRiding(config),
  everyMinutes: 1,
})

export const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits
const seconds = (clock: string) => {
  const [hours, minutes] = clock.split(':').map(Number)
  return hours * 3600 + minutes * 60
}
const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}
export const rings = (area: Area) =>
  area.geometry.type === 'Polygon' ? area.geometry.coordinates : area.geometry.coordinates.flat()

/**
 * The city's areas from least to most deprived, cut into five parts of about equal population. The
 * published quintile is an average of four and puts nearly every area in the middle.
 */
function fifths(scores: Map<string, number>, areas: string[], people: number[]): number[] {
  const counts = new Map<string, number>()
  areas.forEach((area, i) => {
    if (scores.has(area)) counts.set(area, (counts.get(area) ?? 0) + people[i])
  })
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0)
  const fifth = new Map<string, number>()
  let below = 0
  for (const [area, count] of [...counts].sort((a, b) => scores.get(a[0])! - scores.get(b[0])!)) {
    fifth.set(area, 1 + Math.min(4, Math.floor((5 * (below + count / 2)) / total)))
    below += count
  }
  return areas.map((area) => fifth.get(area) ?? 0)
}

/** Spread-out street points standing in for the homes in a block: the middlemost, then each furthest from the rest. */
function samplePoints(block: Area, streets: PointIndex, points: LonLat[], config: CityConfig): number[] {
  const middle = centroid(block).geometry.coordinates as LonLat
  const edge = rings(block)
  const reach = Math.max(...edge.flat().map((corner) => metresBetween(middle, corner as LonLat)))
  // Blocks end at the middle of the street, so a street's own points fall either side of the line.
  const inside = streets
    .within(middle, reach + 20)
    .map(({ index }) => index)
    .filter(
      (index) =>
        booleanPointInPolygon(points[index], block) || edge.some((ring) => metresToLine(points[index], ring) <= 20),
    )
  if (!inside.length)
    return streets
      .within(middle, config.walk.snapMetres)
      .slice(0, 1)
      .map(({ index }) => index)
  const chosen = [inside[0]]
  while (chosen.length < Math.min(config.samplesPerBlock, inside.length)) {
    const apart = (index: number) => Math.min(...chosen.map((other) => metresBetween(points[index], points[other])))
    chosen.push(inside.reduce((best, index) => (apart(index) > apart(best) ? index : best)))
  }
  return chosen
}

const plain = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '')

/** The place whose zone each block is in, -1 where the block is in none. */
function zoneOf(
  { path, name }: { path: string; name: string },
  places: Service['places'],
  middles: LonLat[],
  log: (line: string) => void,
) {
  const zones = (readFeatures(path) as Area[]).map((area) => {
    const named = String(area.properties?.[name])
    const place = places.findIndex((one) => plain(one.name) === plain(named))
    if (place < 0) throw new Error(`No place is called ${named}, which has a zone in ${path}`)
    return { area, place }
  })
  for (const [i, place] of places.entries())
    if (!zones.some((zone) => zone.place === i)) log(`${place.name} has no zone`)
  return middles.map((middle) => zones.find(({ area }) => booleanPointInPolygon(middle, area))?.place ?? -1)
}

/** Everything read and joined for a city, and the two slow questions asked of it. */
export function cityModel(config: CityConfig, log: (line: string) => void = () => {}) {
  const transit = readJson<TransitData>(config.inputs.timetable)
  const walking = config.walk.kmh / 3.6
  if (Math.abs(transit.meta.walkMetersPerSecond - walking) > 0.01)
    throw new Error(`The timetable walks at ${transit.meta.walkMetersPerSecond} m/s and the config at ${walking}`)

  const blocks = (readFeatures(config.inputs.blocks) as Area[]).filter((block) => block.properties?.population > 0)
  const middles = blocks.map((block) => centroid(block).geometry.coordinates as LonLat)
  const areas = readFeatures(config.inputs.areas.path) as Area[]
  const areaOf = (point: LonLat) =>
    String(areas.find((area) => booleanPointInPolygon(point, area))?.properties?.[config.inputs.areas.name] ?? '')

  // People. Blocks are published with a population only, so what is counted by dissemination area is
  // shared among its blocks by population.
  const age = censusTable(config.inputs.age)
  const income = censusTable(config.inputs.income)
  const indigenous = censusTable(config.inputs.indigenous)
  const people = blocks.map((block) => Number(block.properties!.population))
  const daOf = blocks.map((block) => String(block.properties!.parentDaId))
  const share = (part: (da: string) => number, whole: (da: string) => number) =>
    blocks.map((_, i) => {
      const total = whole(daOf[i])
      return total ? round((people[i] * part(daOf[i])) / total) : 0
    })
  const everyone = (da: string) => age(da, 'v_CA21_8')
  const teens = (da: string) => age(da, 'v_CA21_50')
  const elementary = share((da) => age(da, 'v_CA21_32') + 0.6 * teens(da), everyone)
  const secondary = share((da) => 0.4 * teens(da) + 0.6 * age(da, 'v_CA21_71'), everyone)
  const groups = [
    { id: 'low-income', label: 'Low income', people: share((da) => income(da, 'v_CA21_1025'), everyone) },
    { id: 'children', label: 'Children under 15', people: share((da) => age(da, 'v_CA21_11'), everyone) },
    { id: 'older', label: 'Aged 65 and over', people: share((da) => age(da, 'v_CA21_251'), everyone) },
    {
      id: 'indigenous',
      label: 'Indigenous people',
      people: share(
        (da) => indigenous(da, 'v_CA21_4204'),
        (da) => indigenous(da, 'v_CA21_4201'),
      ),
    },
  ]
  const quintile = fifths(
    new Map(
      readJson<{ daCode: string; composite: number | null }[]>(config.inputs.deprivation).flatMap((row) =>
        row.composite === null ? [] : [[String(row.daCode), row.composite]],
      ),
    ),
    daOf,
    people,
  )

  // Where trips start.
  const usable = transit.streetAccessNodes && new Set(transit.streetAccessNodes)
  const streets = new PointIndex(transit.walkNodes, (node) => !usable || usable.has(node))
  const samples = blocks.map((block) => samplePoints(block, streets, transit.walkNodes, config))
  const starts = [...new Set(samples.flat())]
  const off = people.reduce((sum, count, i) => sum + (samples[i].length ? 0 : count), 0)
  log(`${blocks.length} blocks, ${starts.length} starting points, ${off} people off the walking network`)

  const streetAt = cityStreets(config)
  const waitAt = crossingWaits(config)
  const cycling = readCycling(config, streetAt, waitAt)
  const rideStreets = new PointIndex(cycling.points)
  const rideNode = new Map(
    starts.map((node) => [node, rideStreets.within(transit.walkNodes[node], config.cycle.snapMetres)[0]?.index ?? -1]),
  )

  const paths = transit.walkEdges.flatMap((edges, from) =>
    edges.map(([to, metres]) => {
      const [a, b] = [transit.walkNodes[from], transit.walkNodes[to]]
      return { from, to, metres, ...streetAt([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) }
    }),
  )
  const snowOn = (ground: 'cleared' | 'uncleared', { season, riding }: Pace) =>
    season === 'winter' ? Math.min(1, config.winter.walk[ground] * (riding.snow ?? 1)) : 1
  const walkingAt = (pace: Pace) =>
    groupArcs(
      transit.walkNodes.length,
      addCrossings(
        transit.walkNodes.length,
        paths.map(({ from, to, metres, cleared }): Arc => {
          const speed = (pace.walkKmh / 3.6) * snowOn(cleared ? 'cleared' : 'uncleared', pace)
          return [from, to, metres / speed]
        }),
        paths.map(({ rank }) => rank),
        (node, rank) => pace.riding.crossings * waitAt(transit.walkNodes[node], rank),
      ),
    )
  const limit = config.limitMinutes * 60
  const seedsAt = (index: PointIndex, points: LonLat[]) =>
    points.map((point): Seed[] => {
      const nearest = index.within(point, config.walk.snapMetres)[0]
      return nearest ? [[nearest.index, nearest.metres / walking]] : []
    })
  const services = config.services.map((service) => {
    const places = findPlaces(service)
    const seeds = (index: PointIndex) =>
      seedsAt(
        index,
        places.map(({ point }) => point),
      ).map((seed, i) => {
        // The walking network stops where the buses do.
        if (!seed.length) log(`${places[i].name} is off the ${index === streets ? 'walking' : 'cycling'} network`)
        return seed
      })
    const walkSeeds = seeds(streets)
    const rideSeeds = seeds(rideStreets)
    const zone = service.zones && zoneOf(service.zones, places, middles, log)
    const near = (seed: Seed[][], one: number) => (one < 0 ? seed.flat() : seed[one])
    // Every block goes to the nearest place, or the ones in a zone to its own.
    const targets = [...new Set(zone ?? [-1])].map((one) => ({
      zone: one,
      walkSeeds: near(walkSeeds, one),
      rideSeeds: near(rideSeeds, one),
      serves: blocks.map((_, block) => (zone?.[block] ?? -1) === one),
    }))
    const targetOf = blocks.map((_, block) => targets.findIndex(({ serves }) => serves[block]))
    return { config: service, places, zone, targets, targetOf }
  })
  const targets = services.flatMap((service, i) => service.targets.map((target) => ({ ...target, service: i })))
  const firstTarget = services.map((_, i) => targets.findIndex(({ service }) => service === i))
  const targetFor = (service: number, block: number) => firstTarget[service] + services[service].targetOf[block]

  const departures = (window: Service['window'], every: number) => {
    const [from, to] = config.windows[window].map(seconds)
    return Array.from({ length: Math.ceil((to - from) / 60 / every) }, (_, i) => from + i * every * 60)
  }
  const at = new Map(starts.map((node, i) => [node, i]))
  /** A block's figure is the middle one of its starting points. */
  const blockMinutes = (time: (node: number, start: number, block: number) => number) =>
    samples.map((nodes, block) => {
      const value = nodes.length ? median(nodes.map((node) => time(node, at.get(node)!, block))) : Infinity
      return value <= limit ? round(value / 60) : UNREACHED
    })
  const kilometres = services.map(({ places, zone }) =>
    middles.map((middle, block) => {
      const own = zone && zone[block] >= 0 ? [places[zone[block]]] : places
      return round(Math.min(...own.map(({ point }) => metresBetween(middle, point))) / 1000, 2)
    }),
  )
  /** The targets anyone at a starting point goes to. */
  const wantedAt = starts.map(() => new Set<number>())
  samples.forEach((nodes, block) => {
    for (const node of nodes) services.forEach((_, i) => wantedAt[at.get(node)!].add(targetFor(i, block)))
  })

  /** The city at one pace: its networks, and its buses with the walk to them. */
  const movingAt = (assumed: Pace) => {
    const walks = walkingAt(assumed)
    const pace = (assumed.walkKmh / 3.6) * snowOn('cleared', assumed)
    return {
      ...cycling.network({ ...assumed.riding, season: assumed.season }),
      walks,
      pace,
      scan: busScanner({ ...transit, meta: { ...transit.meta, walkMetersPerSecond: pace } }),
      /** Seconds on foot to each stop from where the times on foot start. */
      toStops: (onFoot: Float64Array) =>
        Float64Array.from(transit.stops, ({ access }) => (access ? onFoot[access[0]] + access[1] / pace : Infinity)),
    }
  }

  /** Every service's times from every block, for every minute of its window. */
  const timesIn = (assumed: Pace): ServiceTimes[] => {
    const { walks, calm, any, scan, toStops } = movingAt(assumed)
    const onward = targets.map(({ walkSeeds }) => {
      const walk = timesFrom(walks, walkSeeds)
      // Nearest first, so the search for the best stop can end early.
      const egress = [...toStops(walk)]
        .map((time, stop) => ({ stop, time }))
        .filter(({ time }) => time < limit)
        .sort((a, b) => a.time - b.time)
      return { walk, egress }
    })
    const reachable = starts.map((start, s) => {
      const access = toStops(timesFrom(walks, [[start, 0]], limit))
      const minutes = targets.map((): number[] => [])
      for (const window of ['peak', 'offpeak'] as const) {
        const wanted = [...wantedAt[s]].filter((i) => services[targets[i].service].config.window === window)
        for (const departure of departures(window, assumed.everyMinutes)) {
          const arrival = scan(access, departure, limit)
          for (const i of wanted) {
            let quickest = onward[i].walk[start]
            for (const { stop, time } of onward[i].egress) {
              if (time >= quickest) break
              quickest = Math.min(quickest, arrival[stop] - departure + time)
            }
            minutes[i].push(quickest)
          }
        }
      }
      return minutes.map((all) => (all.length ? { bus: median(all), busBest: Math.min(...all) } : null))
    })
    return services.map((service, i) => {
      const ride = (graph: Arcs) => {
        const times = service.targets.map(({ rideSeeds }) => timesFrom(graph, rideSeeds))
        return blockMinutes((node, _, block) => times[service.targetOf[block]][rideNode.get(node)!] ?? Infinity)
      }
      return {
        walk: blockMinutes((node, _, block) => onward[targetFor(i, block)].walk[node]),
        bus: blockMinutes((_, start, block) => reachable[start][targetFor(i, block)]!.bus),
        busBest: blockMinutes((_, start, block) => reachable[start][targetFor(i, block)]!.busBest),
        calm: ride(calm),
        ride: ride(any),
        km: kilometres[i],
      }
    })
  }

  /** Jobs by the street point they are reached at. Off the network they stay in the total and nobody gets there. */
  const jobSites = (even: boolean) => {
    const sites = new Map<number, { node: number; ride: number; seconds: number; jobs: number }>()
    for (const { point, jobs } of cityJobs(config, undefined, even).places) {
      const [nearest] = streets.within(point, config.walk.snapMetres)
      if (!nearest) continue
      const site = sites.get(nearest.index) ?? {
        node: nearest.index,
        ride: rideStreets.within(point, config.walk.snapMetres)[0]?.index ?? -1,
        seconds: nearest.metres / walking,
        jobs: 0,
      }
      sites.set(nearest.index, { ...site, jobs: site.jobs + jobs })
    }
    return [...sites.values()]
  }

  /** Jobs within each limit of each block, by each set of ways to travel in `MODES`. */
  const jobsIn = (assumed: Pace, even = false): number[][][] => {
    const { walks, calm, scan, toStops } = movingAt(assumed)
    const sites = jobSites(even)
    const limits = config.jobs.limits.map((minutes) => minutes * 60)
    const furthest = Math.max(...limits)
    const fromSite = sites.map(({ node, seconds: lead }) => {
      const walk = timesFrom(walks, [[node, lead]], furthest)
      const stops = toStops(walk)
      const near = [...stops.keys()].filter((stop) => stops[stop] < furthest).sort((a, b) => stops[a] - stops[b])
      return { walk, stops: Int32Array.from(near), times: Float64Array.from(near, (stop) => stops[stop]) }
    })
    const rides = sites.map(({ ride, seconds: lead }) => (ride < 0 ? null : timesFrom(calm, [[ride, lead]], furthest)))
    const leaving = departures(config.jobs.window, assumed.everyMinutes)
    const reached = starts.map((start) => {
      const access = toStops(timesFrom(walks, [[start, 0]], furthest))
      const caught = limits.map(() => new Uint16Array(sites.length))
      for (const departure of leaving) {
        const arrival = scan(access, departure, furthest)
        const soonest = arrival.reduce((a, b) => Math.min(a, b), Infinity) - departure
        for (let site = 0; site < sites.length; site++) {
          const { stops, times } = fromSite[site]
          let quickest = furthest + 1
          // Nearest first, so it ends once even the first stop reached would be too late.
          for (let i = 0; i < stops.length && times[i] + soonest < quickest; i++)
            quickest = Math.min(quickest, arrival[stops[i]] - departure + times[i])
          for (let l = 0; l < limits.length; l++) if (quickest <= limits[l]) caught[l][site]++
        }
      }
      return limits.map((most, l) =>
        MODES.map(({ bus, cycle }) =>
          sites.reduce((sum, { jobs }, site) => {
            const there =
              fromSite[site].walk[start] <= most ||
              // Within the limit for whoever has the usual wait: at least half of the minutes to leave.
              (bus && caught[l][site] * 2 >= leaving.length) ||
              (cycle && (rides[site]?.[rideNode.get(start)!] ?? Infinity) <= most)
            return there ? sum + jobs : sum
          }, 0),
        ),
      )
    })
    return limits.map((_, l) =>
      MODES.map((_mode, m) =>
        samples.map((nodes) =>
          nodes.length ? Math.round(median(nodes.map((node) => reached[at.get(node)!][l][m]))) : 0,
        ),
      ),
    )
  }

  // How often a bus comes within a short walk.
  const metresOnFoot = groupArcs(
    transit.walkNodes.length,
    paths.map(({ from, to, metres }): Arc => [from, to, metres]),
  )
  const [offpeakFrom, offpeakTo] = config.windows.offpeak.map(seconds)
  const tripsAt = transit.stops.map(() => new Set<number>())
  for (const [from, , leaves, , trip, , pickup] of transit.connections)
    if (pickup && leaves >= offpeakFrom && leaves < offpeakTo) tripsAt[from].add(trip)
  const buses = starts.map((start) => {
    const metres = timesFrom(metresOnFoot, [[start, 0]], config.busStopWalkMetres)
    const trips = transit.stops.map(({ access }, stop) =>
      access && metres[access[0]] + access[1] <= config.busStopWalkMetres ? tripsAt[stop].size : 0,
    )
    return (Math.max(...trips) * 3600) / (offpeakTo - offpeakFrom)
  })

  // Build orders.
  const { links, together, candidates } = readLinks(config, cycling, areaOf)
  const counts = { everyone: people, elementary, secondary }
  const homes = samples.flatMap((nodes, block) =>
    nodes.flatMap((start): Home[] => {
      const node = rideNode.get(start)!
      return node < 0 ? [] : [{ node, block, share: 1 / nodes.length }]
    }),
  )
  /** The order for every goal. */
  const orders = ({ riding, rideMinutes, weight, instead, cost, most }: Assumed) => {
    const { calm, any } = cycling.network(riding)
    const added = candidates(riding).map(({ km, arcs }, i) => ({ km: km * cost[i], arcs }))
    const ridden = services.flatMap(({ config: service, targets: all }) =>
      all.map(({ rideSeeds, serves }) => {
        const quickest = timesFrom(any, rideSeeds)
        return {
          service: service.id,
          standard: service.standard,
          times: timesFrom(calm, rideSeeds),
          peopleIn: (block: number) => (serves[block] ? counts[service.who][block] : 0),
          near: homes.map(({ node }) => quickest[node] <= rideMinutes * 60),
        }
      }),
    )
    return config.goals.map((goal) => {
      const { origins, rides } = goalRides(goal, homes, quintile, ridden, { instead, weight })
      return buildOrder(calm, origins, rides, added, { together, most })
    })
  }
  /** What the page needs to try a link of the reader's own, with the usual assumptions. */
  const rideNetwork = (): RideNetwork => {
    const { calm, any } = cycling.network(usualRiding(config))
    const { points, junctions } = cycling
    const tenths = (values: ArrayLike<number>) => Array.from(values, (value) => Math.round(value * 10))
    return {
      lon: points.map(([lon]) => Math.round(lon * 1e5)),
      lat: points.map(([, lat]) => Math.round(lat * 1e5)),
      height: tenths(junctions.height),
      rank: Array.from(junctions.rank),
      halfWait: tenths(junctions.halfWait),
      arcs: {
        count: points.map((_, node) => calm.start[node + 1] - calm.start[node]),
        to: Array.from(calm.to),
        cost: tenths(calm.cost),
      },
      homes: {
        node: homes.map(({ node }) => node),
        block: homes.map(({ block }) => block),
        share: homes.map(({ share: part }) => round(part, 4)),
      },
      targets: services.flatMap(({ config: { id }, targets: all }) =>
        config.goals.some((goal) => goal.services.includes(id))
          ? all.map(({ rideSeeds, zone }) => {
              const quickest = timesFrom(any, rideSeeds)
              return {
                service: id,
                zone,
                seeds: rideSeeds.map(([node, time]): Seed => [node, round(time)]),
                near: homes.map(({ node }) => Number(quickest[node] <= config.links.rideMinutes * 60)).join(''),
              }
            })
          : [],
      ),
      goals: config.goals.map(({ id, services: wanted, quintiles }) => ({
        id,
        services: wanted,
        ...(quintiles && { quintiles }),
      })),
      rules: {
        stepMetres: config.links.stepMetres,
        snapMetres: config.links.snapMetres,
        meetMetres: config.links.meetMetres,
        kmh: config.cycle.kmh,
        climbSecondsPerMetre: config.cycle.climbSecondsPerMetre,
      },
    }
  }

  return {
    transit,
    blocks,
    middles,
    areaOf,
    groups,
    places: services.map(({ places }) => places),
    zones: services.map(({ zone }) => zone),
    counts,
    quintile,
    busesAnHour: samples.map((nodes) =>
      nodes.length ? round(median(nodes.map((node) => buses[at.get(node)!])), 2) : 0,
    ),
    links,
    /** Minutes by calm streets from each block to the nearest of some points. */
    calmRideTo(points: LonLat[]) {
      const { calm } = cycling.network(usualRiding(config))
      const times = timesFrom(calm, seedsAt(rideStreets, points).flat())
      return blockMinutes((node) => times[rideNode.get(node)!] ?? Infinity)
    },
    timesIn,
    jobsIn,
    orders,
    rideNetwork,
  }
}
