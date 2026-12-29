/**
 * Chooses where secure bike parking would serve the most doors in each centre, in stages.
 *
 *   npm run bike-parking:build -- prince-george
 *
 * The method and its limits: docs/bike-parking.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import centroid from '@turf/centroid'
import { polygon } from '@turf/helpers'
import { areaFiles } from '../area-measures/files'
import type { Feature, LineString, Point, Polygon } from 'geojson'
import { chooseSites, coverage, type Doors } from '../../src/lib/bikeParking/sites'
import type { BikeParking, Centre, Stage } from '../../src/lib/bikeParking/types'
import { groupArcs, timesFrom, type Arc } from '../../src/lib/cityAccess/network'
import type { LonLat } from '../../src/lib/cityAccess/types'
import { mulberry32 } from '../../src/lib/trees/treeModel'
import { along, metresBetween, PointIndex } from '../../src/lib/cityAccess/geo'
import { readFeatures, readJson, root, type CityConfig } from '../city-access/inputs'
import { cityModel, round } from '../city-access/model'

type Config = {
  id: string
  name: string
  release: string
  labels: { doors: string }
  /** The OpenStreetMap snapshot that has the campuses' outlines. */
  osm: string
  licences: { path: string; not: Record<string, string> }
  buildings: string
  /** Metres from a site to a door: as good as at the door up to `near`, no use from `far`. */
  walk: { near: number; far: number }
  /** How many sites each stage adds. */
  stages: number[]
  /** The least share of the doors a site has to add. */
  least: number
  tests: {
    runs: number
    near: [number, number]
    far: [number, number]
    /** Share of the doors each run leaves out. */
    leftOut: number
    /** Metres between two sites that count as the same place. */
    within: number
  }
  /** A circle round a point, or a campus by its name in OpenStreetMap. */
  centres: {
    id: string
    name: string
    point?: LonLat
    metres?: number
    osm?: string
    doors: 'licences' | 'buildings'
  }[]
  smallestBuilding: number
}

const DOORS = {
  licences: 'Each licensed business counts once.',
  buildings: 'Each building counts by the ground it covers.',
}

/** A walk across a campus beside the straight line. */
const ROUND_ABOUT = 1.3

type Element = { type: string; id: number; lon?: number; lat?: number; nodes?: number[]; tags?: Record<string, string> }

/** A campus's outline, as OpenStreetMap has it. */
function outlineOf(elements: Element[], name: string) {
  const way = elements.find(({ type, tags }) => type === 'way' && tags?.name === name)
  if (!way) throw new Error(`OpenStreetMap has no outline for ${name}`)
  const at = new Map(elements.flatMap(({ type, id, lon, lat }) => (type === 'node' && lon ? [[id, [lon, lat!]]] : [])))
  return polygon([way.nodes!.map((node) => at.get(node) as LonLat)])
}

async function buildings(url: string, outline: Feature<Polygon>, smallest: number): Promise<Centre['door']> {
  const [xs, ys] = [0, 1].map((axis) => outline.geometry.coordinates[0].map((point) => point[axis]))
  const query = new URLSearchParams({
    where: '1=1',
    geometry: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].join(),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    outFields: 'SHAPE.STArea()',
    f: 'geojson',
  })
  const reply = await fetch(`${url}/query?${query}`)
  if (!reply.ok) throw new Error(`The city's buildings answered ${reply.status}`)
  return ((await reply.json()).features as Feature<Polygon>[])
    .map((building) => ({
      point: centroid(building).geometry.coordinates as LonLat,
      weight: Number(building.properties!['SHAPE.STArea()']),
    }))
    .filter(({ point, weight }) => weight >= smallest && booleanPointInPolygon(point, outline))
}

/** "3rd Ave at Quebec St": the two nearest streets of the city's own. */
function cornerNames(path: string) {
  const spots: LonLat[] = []
  const names: string[] = []
  for (const { geometry, properties } of readFeatures(path)) {
    const name = String(properties?.FullName ?? '').trim()
    if (!name) continue
    for (const spot of along((geometry as LineString).coordinates as LonLat[], 10)) {
      spots.push(spot)
      names.push(name)
    }
  }
  const index = new PointIndex(spots)
  return (point: LonLat) => {
    const near = [...new Set(index.within(point, 150).map((found) => names[found.index]))]
    const second = index.within(point, 30).some((found) => names[found.index] === near[1])
    return near.length ? (second ? `${near[0]} at ${near[1]}` : `Near ${near[0]}`) : 'On campus'
  }
}

const SIDES = ['East', 'Northeast', 'North', 'Northwest', 'West', 'Southwest', 'South', 'Southeast']

/** Which side of a campus a building is on, or the middle of it. */
function sideOf([lon, lat]: LonLat, outline: Feature<Polygon>) {
  const [x, y] = centroid(outline).geometry.coordinates as LonLat
  if (metresBetween([lon, lat], [x, y]) < 60) return 'Middle'
  const angle = Math.atan2(lat - y, (lon - x) * Math.cos((y * Math.PI) / 180))
  return SIDES[(Math.round((angle * 4) / Math.PI) + 8) % 8]
}

async function buildCity(config: Config) {
  const city = readJson<CityConfig>(`scripts/city-access/cities/${config.id}.json`)
  const model = cityModel(city)
  const { transit, counts } = model
  const { elements } = readJson<{ elements: Element[] }>(config.osm)
  const nameOf = cornerNames(city.inputs.roads)
  const streets = new PointIndex(transit.walkNodes)
  const onFoot = groupArcs(
    transit.walkNodes.length,
    transit.walkEdges.flatMap((edges, from) => edges.map(([to, metres]): Arc => [from, to, metres])),
  )
  const licences = readFeatures(config.licences.path).filter(({ properties }) =>
    Object.entries(config.licences.not).every(([key, pattern]) => !new RegExp(pattern).test(properties?.[key])),
  )

  const centres: Centre[] = []
  for (const centre of config.centres) {
    const outline = centre.osm ? outlineOf(elements, centre.osm) : null
    const inside = (point: LonLat) =>
      outline ? booleanPointInPolygon(point, outline) : metresBetween(point, centre.point!) <= centre.metres!
    const door =
      centre.doors === 'buildings'
        ? await buildings(config.buildings, outline!, config.smallestBuilding)
        : licences.flatMap(({ geometry }) => {
            const point = (geometry as Point).coordinates as LonLat
            return inside(point) ? [{ point, weight: 1 }] : []
          })
    // A site is at a street corner downtown. The walking network is thin on a campus, so there it is beside a building.
    const byStreet = centre.doors === 'licences'
    const nodes = byStreet ? transit.walkNodes.flatMap((point, node) => (inside(point) ? [node] : [])) : []
    const places = byStreet ? nodes.map((node) => transit.walkNodes[node]) : door.map(({ point }) => point)
    const seeds = byStreet ? door.map(({ point }) => streets.within(point, 200)[0]) : []
    const doors: Doors = {
      weight: door.map(({ weight }, i) => (byStreet && !seeds[i] ? 0 : weight)),
      metres: byStreet
        ? nodes.map((node) => {
            const reach = timesFrom(onFoot, [[node, 0]], config.tests.far[1])
            return Float64Array.from(seeds, (seed) => (seed ? reach[seed.index] + seed.metres : Infinity))
          })
        : places.map((place) => Float64Array.from(door, ({ point }) => ROUND_ABOUT * metresBetween(place, point))),
    }
    const inStages = (all: Doors, walk: Config['walk']) =>
      config.stages.reduce<number[][]>((stages, count) => [...stages, chooseSites(all, stages.flat(), count, walk)], [])
    const chosen = inStages(doors, config.walk)

    const random = mulberry32(1)
    const between = ([low, high]: [number, number]) => low + random() * (high - low)
    const runs = Array.from({ length: config.tests.runs }, () =>
      inStages(
        {
          ...doors,
          weight: doors.weight.map((weight) => (random() < config.tests.leftOut ? 0 : weight)),
        },
        { near: between(config.tests.near), far: between(config.tests.far) },
      ),
    )
    const point = (site: number) => places[site]
    const held = (site: number, stage: number) =>
      runs.filter((stages) =>
        stages
          .slice(0, stage + 1)
          .flat()
          .some((other) => metresBetween(point(other), point(site)) <= config.tests.within),
      ).length / runs.length

    const minutes = model.calmRideTo(chosen[0].map(point))
    const within = (most: number) =>
      Math.round(
        counts.everyone.reduce((sum, people, i) => sum + (minutes[i] >= 0 && minutes[i] <= most ? people : 0), 0),
      )
    const before: number[] = []
    const corner = ([lon, lat]: LonLat): LonLat => [round(lon, 5), round(lat, 5)]
    centres.push({
      id: centre.id,
      name: centre.name,
      kind: centre.doors,
      doors: DOORS[centre.doors],
      door: door.map((one) => ({ point: corner(one.point), weight: Math.round(one.weight) })),
      people: { twenty: within(20), forty: within(40) },
      sites: chosen.flatMap((sites, stage) =>
        sites.flatMap((site) => {
          // A site that adds next to nothing is not worth listing.
          if (coverage(doors, [...before, site], config.walk) - coverage(doors, before, config.walk) < config.least)
            return []
          before.push(site)
          return {
            name: outline
              ? `${sideOf(point(site), outline)} buildings, ${nameOf(point(site)).replace('Near', 'near')}`
              : nameOf(point(site)),
            point: corner(point(site)),
            stage: (stage + 1) as Stage,
            served: round(coverage(doors, before, config.walk), 3),
            held: round(held(site, stage), 2),
          }
        }),
      ),
    })
    const { people, sites } = centres.at(-1)!
    console.log(`${centre.name}: ${door.length} doors, ${places.length} places,`, people)
    for (const site of sites) console.log(`  ${site.stage} ${site.name}  served ${site.served}  held ${site.held}`)
  }
  const parking: BikeParking = {
    schema: 'bike-parking-v1',
    city: config.id,
    name: config.name,
    release: config.release,
    walk: config.walk,
    tests: { runs: config.tests.runs, within: config.tests.within },
    built: { streets: city.labels.streets, census: city.labels.census, doors: config.labels.doors },
    centres,
  }
  const out = join(root, 'public/data/bike-parking')
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, `${config.id}.json`), `${JSON.stringify(parking)}\n`)
  areaFiles.bikeParking(config.id)
}

for (const id of process.argv.slice(2))
  await buildCity(JSON.parse(readFileSync(join(import.meta.dirname, 'cities', `${id}.json`), 'utf8')) as Config)
