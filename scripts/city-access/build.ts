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
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import centroid from '@turf/centroid'
import type { Feature, LineString, MultiPolygon, Polygon } from 'geojson'
import { buildOrder, type Candidate, type Ride } from '../../src/lib/cityAccess/buildOrder'
import { busScanner } from '../../src/lib/cityAccess/busTimes'
import { groupArcs, timesFrom, type Arc, type Arcs } from '../../src/lib/cityAccess/network'
import { UNREACHED, type BuildOrders, type CityAccess, type LonLat, type Service } from '../../src/lib/cityAccess/types'
import type { TransitData } from '../../src/pages/dev-transit/types'
import { along, lineMetres, metresBetween, metresToLine, PointIndex } from './geo'
import { censusTable, findPlaces, readCyclingGraph, readFeatures, readJson, root, type CityConfig } from './inputs'

type Area = Feature<Polygon | MultiPolygon>

const out = join(root, 'public/data/city-access')
const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits
const seconds = (clock: string) => {
  const [hours, minutes] = clock.split(':').map(Number)
  return hours * 3600 + minutes * 60
}
const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}
const rings = (area: Area) =>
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

/** The cycling graph with every arc turned round, so one search from a shop gives every home's ride to it. */
function cyclingArcs(config: CityConfig) {
  const { graph, geometry } = readCyclingGraph(config.inputs.cycling)
  const points: LonLat[] = Array.from({ length: graph.n }, (_, i) => [graph.nodeLon(i), graph.nodeLat(i)])
  const pushing = config.walk.kmh / 3.6
  const riding = config.cycle.kmh / 3.6
  const quiet = new Set(['cycleway', 'path', 'living_street', 'pedestrian', 'residential', 'service', 'track'])
  const calm: Arc[] = []
  const any: Arc[] = []
  for (let from = 0; from < graph.n; from++)
    for (let arc = graph.indptr[from]; arc < graph.indptr[from + 1]; arc++) {
      const to = graph.head[arc]
      const length = graph.arcLen[arc] / graph.DM
      const kind = graph.meta.classes[graph.arcCls[arc]]
      const climb = (graph.arcGain[arc] / graph.CM) * config.cycle.climbSecondsPerMetre
      const ride = graph.arcFlags[arc] & 2 ? length / riding + climb : Infinity
      const push = graph.arcFlags[arc] & 1 ? length / pushing : Infinity
      const stress = graph.edgeStress[graph.arcEdge[arc]] / 100
      // A painted lane is enough on a collector and not on an arterial.
      const isCalm = stress <= 0.8 || quiet.has(kind) || (kind.startsWith('tertiary') && stress <= 1)
      const quickest = Math.min(ride, push)
      if (!Number.isFinite(quickest)) continue
      any.push([to, from, quickest])
      const gentle = isCalm ? quickest : push
      if (Number.isFinite(gentle)) calm.push([to, from, gentle])
    }
  return { graph, geometry, points, calm: groupArcs(graph.n, calm), any: groupArcs(graph.n, any) }
}

type Cycling = ReturnType<typeof cyclingArcs>

/** The commonest street name along a line, and the names met at its two ends. */
function streetNames({ geometry }: Cycling) {
  const spots: LonLat[] = []
  const names: string[] = []
  for (let edge = 0; edge < geometry.nEdges; edge++) {
    const { name } = geometry.edgeInfo(edge)
    if (!name) continue
    const flat = geometry.edgeCoords(edge)
    const line: LonLat[] = []
    for (let i = 0; i < flat.length; i += 2) line.push([flat[i], flat[i + 1]])
    for (const spot of along(line, 15)) {
      spots.push(spot)
      names.push(name)
    }
  }
  const index = new PointIndex(spots)
  const near = (point: LonLat, metres: number) => index.within(point, metres).map((found) => names[found.index])
  return (line: LonLat[]) => {
    const walked = along(line, 25)
    const votes = new Map<string, number>()
    for (const point of walked) {
      const name = near(point, 25)[0]
      if (name) votes.set(name, (votes.get(name) ?? 0) + 1)
    }
    const [main, count] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
    const street = count >= walked.length / 3 ? main : null
    const crossing = (point: LonLat) => near(point, 60).find((name) => name !== street)
    return { street, ends: [crossing(line[0]), crossing(line.at(-1)!)] }
  }
}

function proposedLinks(config: CityConfig, cycling: Cycling, areaOf: (point: LonLat) => string) {
  const { path, where } = config.inputs.links
  const { stepMetres, snapMetres, crashMetres } = config.links
  const { graph, points } = cycling
  const streets = new PointIndex(points)
  const nameOf = streetNames(cycling)
  const crashes = readFeatures(config.inputs.crashes).map((crash) => ({
    point: (crash.geometry as { coordinates: LonLat }).coordinates,
    count: Number(crash.properties?.crashCount ?? 1),
  }))
  const riding = config.cycle.kmh / 3.6
  const links: (BuildOrders['links'][number] & { line: LonLat[] })[] = []
  const candidates: Candidate[] = []
  let loose = 0
  for (const feature of readFeatures(path)) {
    if (!Object.entries(where).every(([key, value]) => feature.properties?.[key] === value)) continue
    const line = (feature.geometry as LineString).coordinates.map((point) => point.slice(0, 2) as LonLat)
    const chain: { node: number; at: number }[] = []
    along(line, stepMetres).forEach((point, i) => {
      const node = streets.within(point, snapMetres)[0]?.index
      if (node !== undefined && node !== chain.at(-1)?.node) chain.push({ node, at: i * stepMetres })
    })
    const arcs: Arc[] = []
    chain.slice(1).forEach(({ node, at }, i) => {
      const { node: before, at: from } = chain[i]
      // Never quicker than the straight line, however the snapping fell.
      const length = Math.max(at - from, metresBetween(points[before], points[node])) / riding
      const rise = (graph.nodeZ(node) - graph.nodeZ(before)) * config.cycle.climbSecondsPerMetre
      arcs.push([node, before, length + Math.max(0, rise)], [before, node, length + Math.max(0, -rise)])
    })
    if (!arcs.length) loose++
    const { street, ends } = nameOf(line)
    const between = [...new Set(ends.filter(Boolean))].join(' to ')
    const area = areaOf(line[line.length >> 1])
    links.push({
      id: String(feature.properties?.OBJECTID),
      name: [street ?? `Path${area ? ` in ${area}` : ''}`, between].filter(Boolean).join(', '),
      km: round(lineMetres(line) / 1000, 2),
      crashes: crashes.reduce(
        (sum, crash) => sum + (metresToLine(crash.point, line) <= crashMetres ? crash.count : 0),
        0,
      ),
      line,
    })
    candidates.push({ km: lineMetres(line) / 1000, arcs })
  }
  if (loose) console.log(`  ${loose} links touch no street and add nothing`)
  return { links, candidates }
}

function buildCity(config: CityConfig) {
  const started = Date.now()
  console.log(config.name)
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
  console.log(`  ${blocks.length} blocks, ${starts.length} starting points, ${off} people off the walking network`)

  const cycling = cyclingArcs(config)
  const rideStreets = new PointIndex(cycling.points)
  const rideNode = new Map(
    starts.map((node) => [node, rideStreets.within(transit.walkNodes[node], config.cycle.snapMetres)[0]?.index ?? -1]),
  )

  const walks: Arcs = groupArcs(
    transit.walkNodes.length,
    transit.walkEdges.flatMap((edges, from) => edges.map(([to, metres]): Arc => [from, to, metres / walking])),
  )
  const limit = config.limitMinutes * 60
  const services = config.services.map((service) => {
    const places = findPlaces(service)
    const seeds = (index: PointIndex, reach: number, speed: number) =>
      places.flatMap(({ name, point }): [number, number][] => {
        const nearest = index.within(point, reach)[0]
        if (nearest) return [[nearest.index, nearest.metres / speed]]
        // The walking network stops where the buses do.
        console.log(`  ${name} is off the ${index === streets ? 'walking' : 'cycling'} network`)
        return []
      })
    const walkSeeds = seeds(streets, config.walk.snapMetres, walking)
    const rideSeeds = seeds(rideStreets, config.walk.snapMetres, walking)
    const walk = timesFrom(walks, walkSeeds)
    // Nearest first, so the search for the best stop can end early.
    const egress = transit.stops
      .map(({ access }, stop) => ({ stop, time: access ? walk[access[0]] + access[1] / walking : Infinity }))
      .filter(({ time }) => time < limit)
      .sort((a, b) => a.time - b.time)
    return {
      config: service,
      places,
      walk,
      egress,
      calm: timesFrom(cycling.calm, rideSeeds),
      ride: timesFrom(cycling.any, rideSeeds),
    }
  })

  // The bus, for every minute of each window.
  const scan = busScanner(transit)
  const departures = (window: Service['window']) => {
    const [from, to] = config.windows[window].map(seconds)
    return Array.from({ length: (to - from) / 60 }, (_, i) => from + i * 60)
  }
  const reachable = starts.map(() => services.map(() => ({ bus: Infinity, busBest: Infinity })))
  const buses = new Float64Array(starts.length)
  const offpeakHours = departures('offpeak').length / 60
  const [offpeakFrom, offpeakTo] = config.windows.offpeak.map(seconds)
  const tripsAt = transit.stops.map(() => new Set<number>())
  for (const [from, , leaves, , trip, , pickup] of transit.connections)
    if (pickup && leaves >= offpeakFrom && leaves < offpeakTo) tripsAt[from].add(trip)
  starts.forEach((start, s) => {
    const onFoot = timesFrom(walks, [[start, 0]], limit)
    const access = Float64Array.from(transit.stops, ({ access: at }) =>
      at ? onFoot[at[0]] + at[1] / walking : Infinity,
    )
    access.forEach((time, stop) => {
      if (time * walking <= config.busStopWalkMetres) buses[s] = Math.max(buses[s], tripsAt[stop].size / offpeakHours)
    })
    for (const window of ['peak', 'offpeak'] as const) {
      const wanted = services.flatMap((service, i) => (service.config.window === window ? [i] : []))
      const minutes = wanted.map((): number[] => [])
      for (const departure of departures(window)) {
        const arrival = scan(access, departure, limit)
        wanted.forEach((i, w) => {
          let quickest = services[i].walk[start]
          for (const { stop, time } of services[i].egress) {
            if (time >= quickest) break
            quickest = Math.min(quickest, arrival[stop] - departure + time)
          }
          minutes[w].push(quickest)
        })
      }
      wanted.forEach((i, w) => {
        reachable[s][i] = { bus: median(minutes[w]), busBest: Math.min(...minutes[w]) }
      })
    }
  })
  console.log(`  bus times done, ${round((Date.now() - started) / 1000)} s`)

  // A block's figure is the middle one of its starting points.
  const at = new Map(starts.map((node, i) => [node, i]))
  const blockMinutes = (time: (node: number, start: number) => number) =>
    samples.map((nodes) => {
      const value = nodes.length ? median(nodes.map((node) => time(node, at.get(node)!))) : Infinity
      return value <= limit ? round(value / 60) : UNREACHED
    })
  const rideTime = (times: Float64Array) => (node: number) => times[rideNode.get(node)!] ?? Infinity
  const published: Service[] = services.map(({ config: service, places, ...times }, i) => ({
    id: service.id,
    label: service.label,
    noun: service.noun,
    standard: service.standard,
    window: service.window,
    who: service.who,
    ...(service.everyday && { everyday: true }),
    places: places.map(({ name, point }) => ({ name, point: [round(point[0], 5), round(point[1], 5)] })),
    times: {
      walk: blockMinutes((node) => times.walk[node]),
      bus: blockMinutes((_, start) => reachable[start][i].bus),
      busBest: blockMinutes((_, start) => reachable[start][i].busBest),
      calm: blockMinutes(rideTime(times.calm)),
      ride: blockMinutes(rideTime(times.ride)),
      km: middles.map((middle) =>
        round(Math.min(...places.map(({ point }) => metresBetween(middle, point))) / 1000, 2),
      ),
    },
  }))

  // Build orders.
  const { links, candidates } = proposedLinks(config, cycling, areaOf)
  const rideLimit = config.links.rideMinutes * 60
  const goals = config.goals.map((goal) => {
    const wanted = services.filter(({ config: { id } }) => goal.services.includes(id))
    const origins = samples.flatMap((nodes, block) =>
      goal.quintiles && !goal.quintiles.includes(quintile[block])
        ? []
        : nodes.flatMap((start) => {
            const node = rideNode.get(start)!
            return node < 0 ? [] : [{ node, block, share: 1 / nodes.length }]
          }),
    )
    const counts = { everyone: people, elementary, secondary }
    const rides: Ride[] = wanted.map((service) => ({
      times: service.calm,
      standard: service.config.standard,
      people: origins.map(({ block, share: part }) => counts[service.config.who][block] * part),
      // Too far to ride on any street is too far for a new link to change.
      near: origins.map(({ node }) => service.ride[node] <= rideLimit),
    }))
    const { share: before, steps } = buildOrder(
      cycling.calm,
      origins.map(({ node, block, share: part }) => ({ node, people: people[block] * part })),
      rides,
      candidates,
    )
    console.log(`  ${goal.label}: ${steps.length} links, ${round((Date.now() - started) / 1000)} s`)
    return {
      id: goal.id,
      label: goal.label,
      description: goal.description,
      share: round(before, 4),
      steps: steps.map((step) => ({
        link: step.link,
        km: round(step.km, 2),
        gain: round(step.gain),
        people: Math.round(step.people),
        share: round(step.share, 4),
      })),
    }
  })

  const corners = blocks.flatMap((block) => rings(block).flat()) as LonLat[]
  const bound = (axis: 0 | 1, pick: (a: number, b: number) => number) =>
    round(
      corners.reduce((best, corner) => pick(best, corner[axis]), corners[0][axis]),
      4,
    )
  const city: CityAccess = {
    schema: 'city-access-v1',
    city: config.id,
    name: config.name,
    built: {
      timetable: transit.meta.referenceDate,
      streets: config.labels.streets,
      census: config.labels.census,
      links: config.labels.links,
      crashes: config.labels.crashes,
      windows: { peak: config.windows.peak.join('–'), offpeak: config.windows.offpeak.join('–') },
      walkKmh: config.walk.kmh,
      cycleKmh: config.cycle.kmh,
      climbSecondsPerMetre: config.cycle.climbSecondsPerMetre,
      limitMinutes: config.limitMinutes,
    },
    bbox: [bound(0, Math.min), bound(1, Math.min), bound(0, Math.max), bound(1, Math.max)],
    services: published,
    blocks: {
      id: blocks.map((block) => String(block.properties!.id)),
      area: middles.map(areaOf),
      people,
      elementary,
      secondary,
      quintile,
      busesAnHour: samples.map((nodes) =>
        nodes.length ? round(median(nodes.map((node) => buses[at.get(node)!])), 2) : 0,
      ),
      center: middles.map(([lon, lat]) => [round(lon, 5), round(lat, 5)]),
    },
    groups,
    links: { links: links.map(({ line: _, ...link }) => link), goals },
  }
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, `${config.id}.json`), `${JSON.stringify(city)}\n`)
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
    buildCity(JSON.parse(readFileSync(join(cities, file), 'utf8')) as CityConfig)
