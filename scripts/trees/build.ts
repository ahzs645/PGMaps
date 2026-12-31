/**
 * Compares two LiDAR surveys of a city: canopy by hectare, and what became of each tree near a street or a building,
 * with a number that lasts.
 *
 *   npm run trees:gather -- prince-george    reads the surveys first
 *   npm run trees:build -- prince-george
 *
 * The method and its limits: docs/tree-change.md.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import bboxOf from '@turf/bbox'
import type { Feature, MultiPolygon, Point, Polygon } from 'geojson'
import { DRAWN, FATES, matchTrees, type Fate } from '../../src/lib/treeChange/match'
import { numberTrees, type Numbered } from '../../src/lib/treeChange/numbers'
import { TREE_ZOOM, type Canopy, type TreeCity, type TreePoint } from '../../src/lib/treeChange/types'
import { pointTile, type TilePoint } from '../../src/lib/treeChange/vectorTile'
import { PMTILES_PREFIX_BYTES, pmtilesPrefix, pmtilesTileId } from '../../src/lib/offlinePacks/pmtiles'
import { accepted, type Visit } from '../../src/lib/visits/visits'
import { areaFiles } from '../area-measures/files'
import { readFeatures, root } from '../city-access/inputs'
import { utm } from '../sidewalks/ground'
import { BLOCK, OTHERS, SQUARE, workBlocks, type FoundTree, type Shapes, type Square } from './blocks'
import { cache, levels, placeShapes, readLayer, type CityTrees, type SheetFrame } from './grids'

const EXTENT = 8192
/** Metres to a side of the ground one file of numbers covers. */
const LEDGER = 4000
/** Lost crowns listed for each community. */
const BIGGEST = 40

const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits
const read = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T
const here = (...path: string[]) => join(import.meta.dirname, ...path)

/** Accepted visits that say which tree they were to. */
function readVisited(city: string): TreeCity['visits'] {
  const path = here('visits', `${city}.json`)
  if (!existsSync(path)) return []
  return accepted(read<Visit[]>(path)).flatMap(({ at, answers }) => {
    const number = Number(String(answers.tree ?? '').replace(/\D/g, ''))
    if (!number) return []
    const species = String(answers.species ?? '').trim()
    return [{ number, on: at.slice(0, 10), found: String(answers.found), ...(species && { species }) }]
  })
}

function readLedger(city: string): Numbered[] {
  const folder = here('numbers', city)
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .flatMap((file) => readFileSync(join(folder, file), 'utf8').trim().split('\n').slice(1))
    .map((line) => {
      const [number, x, y, width, since, seen] = line.split(',')
      return { number: +number, x: +x, y: +y, width: +width, since, seen }
    })
    .sort((a, b) => a.number - b.number)
}

/** One file for each 4 km square, so a build changes only the files where something did. */
function writeLedger(city: string, ledger: Numbered[]) {
  const files = new Map<string, string[]>()
  for (const { number, x, y, width, since, seen } of ledger) {
    const name = `${Math.floor(x / LEDGER) * 4}-${Math.floor(y / LEDGER) * 4}.csv`
    if (!files.has(name)) files.set(name, ['number,x,y,width,since,seen'])
    files.get(name)!.push([number, round(x), round(y), round(width), since, seen].join())
  }
  mkdirSync(here('numbers', city), { recursive: true })
  for (const [name, lines] of files) writeFileSync(here('numbers', city, name), `${lines.join('\n')}\n`)
}

const none = (): Canopy => ({ looked: 0, was: 0, is: 0, lost: 0, gained: 0 })
function add(sum: Canopy, square: Square) {
  for (const key of ['looked', 'was', 'is', 'lost', 'gained'] as const) sum[key] += square[key]
}
const hectares = (canopy: Canopy) =>
  Object.fromEntries(Object.entries(canopy).map(([key, metres]) => [key, round(metres / 10000)])) as Canopy

/** Where a place falls among the tiles: which one, and how far across it. */
function onTile([lon, lat]: [number, number]) {
  const all = 2 ** TREE_ZOOM
  const sine = Math.sin((lat * Math.PI) / 180)
  const [x, y] = [all * (lon / 360 + 0.5), all * (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI))]
  const [tx, ty] = [Math.floor(x), Math.floor(y)]
  return { tx, ty, x: Math.floor((x - tx) * EXTENT), y: Math.floor((y - ty) * EXTENT) }
}

function writeTiles(
  path: string,
  points: { point: [number, number]; properties: TreePoint }[],
  bbox: TreeCity['bbox'],
) {
  const tiles = new Map<number, TilePoint[]>()
  for (const { point, properties } of points) {
    const { tx, ty, x, y } = onTile(point)
    const id = pmtilesTileId(TREE_ZOOM, tx, ty)
    if (!tiles.has(id)) tiles.set(id, [])
    tiles.get(id)!.push({ x, y, properties })
  }
  const packed = [...tiles]
    .sort(([a], [b]) => a - b)
    .map(([id, list]) => ({ id, bytes: gzipSync(pointTile('trees', list, EXTENT), { level: 9 }) }))
  const metadata = Buffer.from(JSON.stringify({ vector_layers: [{ id: 'trees', fields: {} }] }))
  const prefix = pmtilesPrefix(
    packed.map(({ id, bytes }) => ({ id, length: bytes.length })),
    {
      tileType: 'mvt',
      gzipped: true,
      minZoom: TREE_ZOOM,
      maxZoom: TREE_ZOOM,
      bounds: bbox,
      metadataLength: metadata.length,
    },
  )
  if (prefix.length !== PMTILES_PREFIX_BYTES) throw new Error('The tile directory is the wrong length')
  const all = Buffer.concat([prefix, metadata, ...packed.map(({ bytes }) => bytes)])
  writeFileSync(path, all)
  return { tiles: packed.length, megabytes: round(all.length / 1e6) }
}

async function buildCity(config: CityTrees) {
  const started = Date.now()
  const say = (what: string) => console.log(`${what}, ${Math.round((Date.now() - started) / 1000)} s`)
  const projection = utm(config.zone)
  const frames = read<SheetFrame[]>(join(cache, config.id, 'sheets.json'))
  const { bySheet, ground } = levels(config.id, frames, config.surveys)
  const sheets = frames.map((frame, i) => ({ ...frame, levels: bySheet[i] }))
  say(`${frames.length} sheets levelled`)

  const ledger = readLedger(config.id)
  const parks = readFeatures(config.parkTrees).filter(({ geometry }) => geometry?.type === 'Point') as Feature<Point>[]
  const { service, buildings, layers } = config.notTrees
  const blocked = await Promise.all(
    layers.map(async ({ path, metres }) => placeShapes(await readLayer(config.id, service, path), projection, metres)),
  )
  const shapes: Shapes = {
    blocked: blocked.flat(),
    town: [
      ...placeShapes(await readLayer(config.id, service, buildings), projection, config.town),
      ...placeShapes(readFeatures(config.streets), projection, config.town),
      ...placeShapes(parks, projection, config.town),
      // A tree with a number is always looked for again.
      ...ledger.map(({ x, y }): Shapes['town'][number] => ({
        lines: [[[x, y]]],
        filled: false,
        reach: 3,
        box: [x - 3, y - 3, x + 3, y + 3],
      })),
    ],
  }
  const shapesFile = join(cache, config.id, 'shapes.json')
  writeFileSync(shapesFile, JSON.stringify(shapes))

  // The blocks with any of the city in them.
  const communities = (readFeatures(config.communities.path) as Feature<Polygon | MultiPolygon>[]).map((feature) => ({
    name: String(feature.properties![config.communities.name]).replace(/\s+/g, ' ').trim(),
    feature,
    bbox: bboxOf(feature),
  }))
  communities.sort((a, b) => a.name.localeCompare(b.name))
  const lonLat = (x: number, y: number) => projection.inverse([x, y]) as [number, number]
  const communityAt = (x: number, y: number) => {
    const point = lonLat(x, y)
    return communities.findIndex(
      ({ feature, bbox: [w, s, e, n] }) =>
        point[0] >= w && point[0] <= e && point[1] >= s && point[1] <= n && booleanPointInPolygon(point, feature),
    )
  }
  const corners = (list: number[], up: boolean) =>
    up
      ? Math.ceil(list.reduce((a, b) => Math.max(a, b)) / BLOCK)
      : Math.floor(list.reduce((a, b) => Math.min(a, b)) / BLOCK)
  const west = corners(
    frames.map((frame) => frame.west),
    false,
  )
  const east = corners(
    frames.map((frame) => frame.west + frame.width),
    true,
  )
  const south = corners(
    frames.map((frame) => frame.north - frame.height),
    false,
  )
  const north = corners(
    frames.map((frame) => frame.north),
    true,
  )
  const across = ((east - west) * BLOCK) / SQUARE
  const communityOf = new Int16Array((across * (north - south) * BLOCK) / SQUARE)
  const squareAt = (x: number, y: number) =>
    Math.floor((north * BLOCK - y) / SQUARE) * across + Math.floor((x - west * BLOCK) / SQUARE)
  communityOf.forEach((_, i) => {
    const [column, row] = [i % across, Math.floor(i / across)]
    communityOf[i] = communityAt(west * BLOCK + (column + 0.5) * SQUARE, north * BLOCK - (row + 0.5) * SQUARE)
  })
  // A hectare's canopy goes to the community its middle is in. Where a boundary crosses it, each tree is placed by itself.
  const crossed = new Set<number>()
  for (const { feature } of communities)
    for (const ring of feature.geometry.type === 'Polygon'
      ? feature.geometry.coordinates
      : feature.geometry.coordinates.flat())
      ring.forEach((at, i) => {
        const [ax, ay] = projection.forward(ring[Math.max(0, i - 1)] as [number, number])
        const [bx, by] = projection.forward(at as [number, number])
        const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 5) || 1
        for (let k = 0; k <= steps; k++)
          crossed.add(squareAt(ax + ((bx - ax) * k) / steps, ay + ((by - ay) * k) / steps))
      })
  const placeTree = (x: number, y: number) => {
    const square = squareAt(x, y)
    return crossed.has(square) ? communityAt(x, y) : communityOf[square]
  }
  const wanted = new Set<string>()
  communityOf.forEach((community, i) => {
    if (community < 0 && !crossed.has(i)) return
    const each = BLOCK / SQUARE
    wanted.add(`${west + Math.floor((i % across) / each)},${north - Math.floor(Math.floor(i / across) / each)}`)
  })
  const jobs = [...wanted].map((key) => {
    const [x, y] = key.split(',').map(Number)
    return { west: x * BLOCK, north: y * BLOCK }
  })
  say(`${jobs.length} blocks to look over`)
  const results = await workBlocks({ config, sheets, shapes: shapesFile }, jobs, (done) => {
    if (done % 40 === 0) say(`${done} blocks done`)
  })

  const squares = results
    .flatMap((result) => result.squares)
    .map((square) => ({ ...square, community: communityOf[squareAt(square.west + 1, square.north - 1)] }))
    .filter(({ community, looked }) => community >= 0 && looked > 0)
  const total = none()
  const canopies = communities.map(none)
  for (const square of squares) {
    add(total, square)
    add(canopies[square.community], square)
  }
  const trees = results
    .flatMap((result) => result.trees)
    .map((tree) => ({ ...tree, community: placeTree(tree.x, tree.y) }))
    .filter(({ community }) => community >= 0)
  const tally = (list: { fate: Fate }[]) => {
    const counts = Object.fromEntries(FATES.map((fate) => [fate, 0])) as Record<Fate, number>
    for (const { fate } of list) counts[fate]++
    return counts
  }
  const usual = tally(trees)
  // The runs count a few trees past the city's limits, so they are read as shares of the usual count there.
  const runs = Array.from({ length: OTHERS.length + 1 }, (_, i) =>
    FATES.map((_fate, k) => results.reduce((sum, result) => sum + result.runs[i][k], 0)),
  )
  const counts = Object.fromEntries(
    FATES.map((fate, k) => {
      const shares = runs.map((run) => (runs[0][k] ? run[k] / runs[0][k] : 1))
      return [
        fate,
        {
          usual: usual[fate],
          least: Math.round(usual[fate] * Math.min(...shares)),
          most: Math.round(usual[fate] * Math.max(...shares)),
        },
      ]
    }),
  ) as TreeCity['counts']
  say(`${trees.length} trees`)

  const numbered = numberTrees(ledger, trees, config.release)
  writeLedger(config.id, numbered.ledger)
  say(`${ledger.length} numbers before, ${numbered.ledger.length} now`)

  const listed = parks.map(({ geometry }) => {
    const [x, y] = projection.forward(geometry.coordinates.slice(0, 2) as [number, number])
    return { x, y, width: 0 }
  })
  const inCity = listed.map(({ x, y }) => communityAt(x, y) >= 0)
  const near = matchTrees(
    listed,
    trees.map(({ x, y }) => ({ x, y, width: 0 })),
    1.25,
  )
  const park = new Map<number, string>()
  near.forEach((tree, i) => {
    if (tree >= 0) park.set(tree, String(parks[i].properties?.CommonName ?? '').trim() || 'Unnamed')
  })

  const tenths = (metres: number) => Math.round(metres * 10)
  const pointOf = ({ x, y }: FoundTree) => lonLat(x, y)
  const bbox = bboxOf({
    type: 'FeatureCollection',
    features: communities.map(({ feature }) => feature),
  }) as TreeCity['bbox']
  const out = join(root, 'public/data/trees')
  mkdirSync(out, { recursive: true })
  const written = writeTiles(
    join(out, `${config.id}.pmtiles`),
    // What changed is drawn over what did not, so it comes last.
    DRAWN.flatMap((fate) => trees.map((tree, i) => ({ tree, i })).filter(({ tree }) => tree.fate === fate)).map(
      ({ tree, i }) => ({
        point: pointOf(tree),
        properties: {
          id: numbered.numbers[i],
          fate: tree.fate,
          ...(tree.before !== null && { was: tenths(tree.before) }),
          ...(tree.after !== null && { is: tenths(tree.after) }),
          width: tenths(tree.width),
          ...(park.has(i) && { park: park.get(i)! }),
        },
      }),
    ),
    bbox,
  )
  const percent = (part: number, whole: number) => Math.round((100 * part) / whole)
  const checks = here('checks', `${config.id}.json`)
  const city: TreeCity = {
    schema: 'tree-change-v2',
    city: config.id,
    name: config.name,
    release: config.release,
    surveys: config.surveys,
    sheets: frames.length,
    bbox: bbox.map((value) => round(value, 5)) as TreeCity['bbox'],
    canopy: hectares(total),
    communities: communities.map(({ name, bbox: box }, i) => ({
      name,
      bbox: box.map((value) => round(value, 5)) as TreeCity['bbox'],
      canopy: hectares(canopies[i]),
      trees: tally(trees.filter(({ community }) => community === i)),
    })),
    town: config.town,
    counts,
    runs: OTHERS.length,
    parkTrees: {
      listed: inCity.filter(Boolean).length,
      found: near.filter((tree, i) => inCity[i] && tree >= 0).length,
      gone: near.filter((tree, i) => inCity[i] && tree >= 0 && trees[tree].fate === 'gone').length,
    },
    checked: existsSync(checks) ? read<TreeCity['checked']>(checks) : null,
    ground,
    visits: readVisited(config.id),
    biggest: communities
      .flatMap((_, community) =>
        trees
          .map((tree, i) => ({ tree, number: numbered.numbers[i] }))
          .filter(({ tree }) => tree.fate === 'gone' && tree.community === community)
          .sort((a, b) => b.tree.width - a.tree.width || a.number - b.number)
          .slice(0, BIGGEST),
      )
      .sort((a, b) => b.tree.width - a.tree.width || a.number - b.number)
      .map(({ tree, number }) => ({
        number,
        point: pointOf(tree).map((value) => round(value, 6)) as [number, number],
        height: round(tree.before!),
        width: round(tree.width),
        community: tree.community,
      })),
    squares: {
      zone: config.zone,
      west: west * BLOCK,
      north: north * BLOCK,
      size: SQUARE,
      community: squares.map(({ community }) => community),
      column: squares.map((square) => (square.west - west * BLOCK) / SQUARE),
      row: squares.map((square) => (north * BLOCK - square.north) / SQUARE),
      was: squares.map(({ was, looked }) => percent(was, looked)),
      is: squares.map(({ is, looked }) => percent(is, looked)),
      lost: squares.map(({ lost, looked }) => percent(lost, looked)),
      gained: squares.map(({ gained, looked }) => percent(gained, looked)),
    },
  }
  writeFileSync(join(out, `${config.id}.json`), `${JSON.stringify(city)}\n`)
  areaFiles.trees(config.id)
  rmSync(shapesFile)
  // For scripts/trees/sample.py, which draws trees to judge by eye.
  writeFileSync(
    join(cache, config.id, 'trees.json'),
    JSON.stringify(
      trees.map(({ x, y, width, fate, before, after }, i) => [
        numbered.numbers[i],
        round(x),
        round(y),
        round(width),
        fate,
        round(after ?? before ?? 0),
      ]),
    ),
  )
  const { canopy, runs: settings, parkTrees, checked } = city
  console.log(JSON.stringify({ canopy, counts, settings, parkTrees, checked, ground, written }, null, 1))
  say('Done')
}

for (const id of process.argv.slice(2)) await buildCity(read<CityTrees>(here('cities', `${id}.json`)))
