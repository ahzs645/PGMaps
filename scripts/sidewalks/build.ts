/**
 * Builds a city's sidewalk map: how steep and how wide each sidewalk is, from the city's list and LidarBC's ground.
 *
 *   npm run sidewalks:build                  every city in cities/
 *   npm run sidewalks:build -- prince-george
 *
 * The method, its limits and how to add a city: docs/sidewalks.md.
 */
import { lineString } from '@turf/helpers'
import simplify from '@turf/simplify'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CityAccess } from '../../src/lib/cityAccess/types'
import { gradePieces, type GradePiece } from '../../src/lib/sidewalks/grade'
import { metresByVerdict, TRAVELLERS } from '../../src/lib/sidewalks/travellers'
import type { Curb, Piece, SidewalkCity, Survey, Walk } from '../../src/lib/sidewalks/types'
import { accepted, type Visit } from '../../src/lib/visits/visits'
import { metresBetween, metresToLine, PointIndex } from '../../src/lib/cityAccess/geo'
import { readFeatures, readJson, root } from '../city-access/inputs'
import { areaFiles } from '../area-measures/files'
import { readGround, utm } from './ground'
import { lines, mainStreets, stations, type Config } from './streets'

type LonLat = [number, number]
type Osm = {
  elements: {
    type: string
    id: number
    lon?: number
    lat?: number
    nodes?: number[]
    tags?: Record<string, string>
  }[]
}

const out = join(root, 'public/data/sidewalks')
const round = (value: number, digits = 0) => Math.round(value * 10 ** digits) / 10 ** digits
/** A line with only the points it needs to stay within half a metre. */
const drawn = (line: LonLat[]) =>
  simplify(lineString(line), { tolerance: 0.000005, highQuality: true }).geometry.coordinates.map(
    (point) => point.map((value) => round(value, 6)) as LonLat,
  )

/** The place without its house number, which the city's list starts with: "2704 Upland St". */
const placeOf = (location: unknown) =>
  String(location ?? '')
    .replace(/^\s*\d[\d\s-]*(?=[A-Z][a-z])/, '')
    .replace(/\s*-\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim() || 'Unnamed'
/** Zero is blank, and a few walkways are in centimetres or typed wrong. */
const widthOf = (width: unknown) => (typeof width === 'number' && width >= 0.5 && width <= 10 ? width : null)

async function buildCity(config: Config) {
  const started = Date.now()
  const projection = utm(config.utm)
  const sources = (['sidewalk', 'walkway'] as const).flatMap((kind) =>
    readFeatures(config[`${kind}s`])
      .filter(({ properties }) => properties?.LifeCycleStatus === 'ACT')
      .map((feature) => ({ kind, feature })),
  )
  const { height, sheets, years } = await readGround(
    config.bbox,
    sources.flatMap(({ feature }) => lines(feature).flat()),
  )
  console.log(`${config.name}: ${sources.length} paths, ${sheets} ground sheets from ${years.join(', ')}`)

  const osm = readJson<Osm>(config.openStreetMap)
  const node = new Map(
    osm.elements.flatMap(({ type, id, lon, lat }) => (type === 'node' && lon ? [[id, [lon, lat!] as LonLat]] : [])),
  )
  const bridges = osm.elements
    .filter(({ type, tags }) => type === 'way' && tags?.highway && tags.bridge && tags.bridge !== 'no')
    .map(({ nodes }) => nodes!.map((id) => node.get(id)).filter((point) => point !== undefined))
    .filter((line) => line.length > 1)
  const onBridge = (point: LonLat) =>
    bridges.some((line) => metresBetween(point, line[0]) < 800 && metresToLine(point, line) < 18)

  const { blocks } = readJson<CityAccess>(config.people)
  const homes = new PointIndex(blocks.center)
  const peopleNear = (point: LonLat) =>
    homes.within(point, 400).reduce((sum, { index }) => sum + blocks.people[index], 0)
  const allStops = readFeatures(config.stops).filter(({ properties }) => properties?.LifeCycleStatus === 'ACT')
  const pointOf = ({ geometry }: GeoJSON.Feature) => (geometry as GeoJSON.Point).coordinates.slice(0, 2) as LonLat
  const stopIndex = new PointIndex(allStops.map(pointOf))

  const survey = config.survey ? readJson<Survey>(config.survey) : null
  const walked = new Set(survey?.walked)
  const walks: Walk[] = []
  const pieces: Piece[] = []
  const shapes: LonLat[][] = []
  for (const { kind, feature } of sources) {
    const { AssetID, Location, StreetName, Width, SurfaceMaterial, InstallDate } = feature.properties!
    const walk = walks.length
    walks.push({
      id: String(AssetID),
      kind,
      name: String(StreetName ?? '').trim() || placeOf(Location),
      width: widthOf(Width),
      surface: config.surfaces[SurfaceMaterial] ?? 'Not recorded',
      built: InstallDate === null ? null : new Date(InstallDate).getUTCFullYear(),
      surveyed: walked.has(String(AssetID)),
    })
    for (const line of lines(feature)) {
      const at = stations(line, projection)
      // The middle of three heights, on the line and a metre to each side, so a curb edge does not count.
      const heights = at.map(({ x, y, across: [ax, ay] }) => {
        const three = [height(x, y), height(x + ax, y + ay), height(x - ax, y - ay)].filter(Number.isFinite)
        return three.length ? three.sort((a, b) => a - b)[three.length >> 1] : NaN
      })
      const places = at.map(({ x, y }) => projection.inverse([x, y]) as LonLat)
      const parts: GradePiece[] = gradePieces(heights, places.map(onBridge))
      if (!parts.length) parts.push({ from: 0, to: at.length, grade: null, why: 'gap' })
      for (const { from, to, grade, why } of parts) {
        const shape = [...places.slice(from, to + 1), ...(to >= places.length - 1 ? [line.at(-1)!] : [])]
        const center = places[Math.min(places.length - 1, (from + to) >> 1)]
        pieces.push({
          walk,
          metres: round(to - from + (to >= places.length - 1 ? metresBetween(places.at(-1)!, line.at(-1)!) : 0)),
          grade: grade === null ? null : round(grade, 1),
          ...(why && { why }),
          people: peopleNear(center),
          stops: stopIndex.within(center, 50).length,
          center: center.map((value) => round(value, 5)) as LonLat,
        })
        shapes.push(drawn(shape))
      }
    }
  }

  const streets = mainStreets(config, blocks, projection)
  const gaps: (SidewalkCity['streets']['gaps'][number] & { line: LonLat[] })[] = []
  for (const { name, points } of streets) {
    let run: LonLat[] = []
    const end = () => {
      if (run.length > 1)
        gaps.push({
          name,
          metres: (run.length - 1) * 10,
          people: peopleNear(run[run.length >> 1]),
          center: run[run.length >> 1].map((value) => round(value, 5)) as LonLat,
          line: run,
        })
      run = []
    }
    for (const { point, sidewalk } of points)
      if (sidewalk) end()
      else {
        if (run.length && metresBetween(run.at(-1)!, point) > 15) end()
        run.push(point)
      }
    end()
  }

  // The piece within 10 m: on the path the survey named where it can be, or else the nearest.
  const pieceAt = (point: LonLat, id: string | null) => {
    const near = shapes.flatMap((shape, piece) => {
      if (metresBetween(point, pieces[piece].center) > pieces[piece].metres + 20) return []
      const metres = metresToLine(point, shape)
      return metres <= 10 ? [{ piece, metres, other: walks[pieces[piece].walk].id === id ? 0 : 1 }] : []
    })
    return near.sort((a, b) => a.other - b.other || a.metres - b.metres)[0]?.piece ?? null
  }

  const curbs = accepted(readJson<Visit[]>(config.visits))
  const crossings = readFeatures(config.crossings).map((feature) => {
    const { tags, signals } = feature.properties!
    const point = pointOf(feature)
    const visit = curbs.findLast((one) => metresBetween(one.point, point) < 12)
    const said = visit?.answers.curb ?? tags.kerb
    const curb: Curb =
      said === 'raised' ? 'raised' : ['lowered', 'flush'].includes(String(said)) ? 'lowered' : 'unknown'
    return { point: point.map((value) => round(value, 5)) as LonLat, curb, signal: signals === true }
  })

  const city: SidewalkCity = {
    schema: 'sidewalks-v1',
    city: config.id,
    name: config.name,
    release: config.release,
    built: {
      ...config.labels,
      ground: `LidarBC 1 m bare earth, ${years.join(' and ')}`,
    },
    bbox: config.bbox,
    walks,
    pieces,
    survey: survey && {
      when: survey.when,
      source: survey.source,
      found: survey.found.map(({ kind, point, walk }) => ({
        kind,
        point: point.map((value) => round(value, 5)) as LonLat,
        piece: pieceAt(point, walk),
      })),
    },
    crossings,
    stops: allStops
      .filter(({ properties }) => properties?.Sidewalk === 0)
      .map((stop) => ({
        point: pointOf(stop).map((value) => round(value, 5)) as LonLat,
        name: String(stop.properties?.StopName ?? 'Bus stop').trim(),
      })),
    steps: osm.elements
      .filter(({ type, tags }) => type === 'way' && tags?.highway === 'steps')
      .flatMap(({ nodes, tags }) => {
        const line = nodes!.map((id) => node.get(id)).filter((point) => point !== undefined)
        const point = line[line.length >> 1]?.map((value) => round(value, 5)) as LonLat | undefined
        return point ? [{ point, handrail: tags!.handrail === 'yes' }] : []
      }),
    streets: {
      km: round(streets.reduce((sum, { points }) => sum + points.length, 0) / 100, 1),
      gaps: gaps.map(({ line: _, ...gap }) => gap),
    },
  }
  mkdirSync(out, { recursive: true })
  const collection = (features: LonLat[][]) =>
    `${JSON.stringify({
      type: 'FeatureCollection',
      features: features.map((coordinates, id) => ({
        type: 'Feature',
        id,
        properties: { id },
        geometry: { type: 'LineString', coordinates },
      })),
    })}\n`
  writeFileSync(join(out, `${config.id}.json`), `${JSON.stringify(city)}\n`)
  writeFileSync(join(out, `${config.id}-pieces.geojson`), collection(shapes))
  writeFileSync(join(out, `${config.id}-gaps.geojson`), collection(gaps.map(({ line }) => drawn(line))))
  areaFiles.sidewalks(config.id)
  for (const traveller of TRAVELLERS) console.log(`  ${traveller.label}`, metresByVerdict(pieces, walks, traveller))
  console.log(`  ${pieces.length} pieces, ${gaps.length} gaps, ${round((Date.now() - started) / 1000)} s`)
}

const cities = join(import.meta.dirname, 'cities')
const wanted = process.argv.slice(2)
for (const file of readdirSync(cities))
  if (!wanted.length || wanted.includes(file.replace('.json', '')))
    await buildCity(JSON.parse(readFileSync(join(cities, file), 'utf8')) as Config)
