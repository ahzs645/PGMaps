import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import centroid from '@turf/centroid'
import type { Feature, MultiPolygon, Polygon } from 'geojson'
import { buildOrder, type Ride } from '../../src/lib/cityAccess/buildOrder'
import { busScanner } from '../../src/lib/cityAccess/busTimes'
import { addCrossings } from '../../src/lib/cityAccess/crossings'
import { groupArcs, timesFrom, type Arc } from '../../src/lib/cityAccess/network'
import { UNREACHED, type LonLat, type Season, type Service, type ServiceTimes } from '../../src/lib/cityAccess/types'
import type { TransitData } from '../../src/pages/dev-transit/types'
import { readCycling, readLinks, usualRiding, type Riding } from './cycling'
import { metresBetween, metresToLine, PointIndex } from './geo'
import { censusTable, findPlaces, readFeatures, readJson, type CityConfig } from './inputs'
import { cityStreets, crossingWaits } from './streets'

type Area = Feature<Polygon | MultiPolygon>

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
  const walkingIn = (season: Season) =>
    groupArcs(
      transit.walkNodes.length,
      addCrossings(
        transit.walkNodes.length,
        paths.map(({ from, to, metres, cleared }): Arc => {
          const pace = season === 'winter' ? config.winter.walk[cleared ? 'cleared' : 'uncleared'] : 1
          return [from, to, metres / (walking * pace)]
        }),
        paths.map(({ rank }) => rank),
        (node, rank) => waitAt(transit.walkNodes[node], rank),
      ),
    )
  const limit = config.limitMinutes * 60
  const services = config.services.map((service) => {
    const places = findPlaces(service)
    const seeds = (index: PointIndex, reach: number) =>
      places.flatMap(({ name, point }): [number, number][] => {
        const nearest = index.within(point, reach)[0]
        if (nearest) return [[nearest.index, nearest.metres / walking]]
        // The walking network stops where the buses do.
        log(`${name} is off the ${index === streets ? 'walking' : 'cycling'} network`)
        return []
      })
    return {
      config: service,
      places,
      walkSeeds: seeds(streets, config.walk.snapMetres),
      rideSeeds: seeds(rideStreets, config.walk.snapMetres),
    }
  })

  const departures = (window: Service['window']) => {
    const [from, to] = config.windows[window].map(seconds)
    return Array.from({ length: (to - from) / 60 }, (_, i) => from + i * 60)
  }
  const at = new Map(starts.map((node, i) => [node, i]))
  /** A block's figure is the middle one of its starting points. */
  const blockMinutes = (time: (node: number, start: number) => number) =>
    samples.map((nodes) => {
      const value = nodes.length ? median(nodes.map((node) => time(node, at.get(node)!))) : Infinity
      return value <= limit ? round(value / 60) : UNREACHED
    })
  const kilometres = services.map(({ places }) =>
    middles.map((middle) => round(Math.min(...places.map(({ point }) => metresBetween(middle, point))) / 1000, 2)),
  )

  /** Every service's times from every block, for every minute of its window. */
  const timesIn = (season: Season): ServiceTimes[] => {
    const walks = walkingIn(season)
    const { calm, any } = cycling.network({ ...usualRiding(config), season })
    const pace = walking * (season === 'winter' ? config.winter.walk.cleared : 1)
    const scan = busScanner({ ...transit, meta: { ...transit.meta, walkMetersPerSecond: pace } })
    const onward = services.map(({ walkSeeds }) => {
      const walk = timesFrom(walks, walkSeeds)
      // Nearest first, so the search for the best stop can end early.
      const egress = transit.stops
        .map(({ access }, stop) => ({ stop, time: access ? walk[access[0]] + access[1] / pace : Infinity }))
        .filter(({ time }) => time < limit)
        .sort((a, b) => a.time - b.time)
      return { walk, egress }
    })
    const reachable = starts.map((start) => {
      const onFoot = timesFrom(walks, [[start, 0]], limit)
      const access = Float64Array.from(transit.stops, ({ access: near }) =>
        near ? onFoot[near[0]] + near[1] / pace : Infinity,
      )
      const minutes = services.map((): number[] => [])
      for (const window of ['peak', 'offpeak'] as const) {
        const wanted = services.flatMap((service, i) => (service.config.window === window ? [i] : []))
        for (const departure of departures(window)) {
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
      return minutes.map((all) => ({ bus: median(all), busBest: Math.min(...all) }))
    })
    return services.map(({ rideSeeds }, i) => {
      const ride = (times: Float64Array) => blockMinutes((node) => times[rideNode.get(node)!] ?? Infinity)
      return {
        walk: blockMinutes((node) => onward[i].walk[node]),
        bus: blockMinutes((_, start) => reachable[start][i].bus),
        busBest: blockMinutes((_, start) => reachable[start][i].busBest),
        calm: ride(timesFrom(calm, rideSeeds)),
        ride: ride(timesFrom(any, rideSeeds)),
        km: kilometres[i],
      }
    })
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
  const { links, pairs, candidates } = readLinks(config, cycling, areaOf)
  const counts = { everyone: people, elementary, secondary }
  /** The order for every goal. */
  const orders = ({ riding, rideMinutes, weight, instead, cost, most }: Assumed) => {
    const { calm, any } = cycling.network(riding)
    const added = candidates(riding).map(({ km, arcs }, i) => ({ km: km * cost[i], arcs }))
    const times = new Map(
      services.map(({ config: { id }, rideSeeds }) => [
        id,
        { calm: timesFrom(calm, rideSeeds), any: timesFrom(any, rideSeeds) },
      ]),
    )
    return config.goals.map((goal) => {
      const origins = samples.flatMap((nodes, block) =>
        goal.quintiles && !goal.quintiles.includes(quintile[block])
          ? []
          : nodes.flatMap((start) => {
              const node = rideNode.get(start)!
              return node < 0 ? [] : [{ node, block, share: 1 / nodes.length }]
            }),
      )
      const rides = goal.services.map((id): Ride => {
        const service = config.services.find((one) => one.id === (instead[id] ?? id))!
        const { calm: gentle, any: quickest } = times.get(service.id)!
        return {
          times: gentle,
          standard: service.standard,
          people: origins.map(({ block, share: part }) => counts[service.who][block] * part * (weight[id] ?? 1)),
          // Too far to ride on any street is too far for a new link to change.
          near: origins.map(({ node }) => quickest[node] <= rideMinutes * 60),
        }
      })
      return buildOrder(calm, origins, rides, added, { pairs, most })
    })
  }

  return {
    transit,
    blocks,
    middles,
    areaOf,
    groups,
    places: services.map(({ places }) => places),
    counts,
    quintile,
    busesAnHour: samples.map((nodes) =>
      nodes.length ? round(median(nodes.map((node) => buses[at.get(node)!])), 2) : 0,
    ),
    links,
    timesIn,
    orders,
  }
}
