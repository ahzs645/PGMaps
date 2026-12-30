import { classifyRings, VectorTile, type VectorTileFeature } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import clipping from 'polygon-clipping'
import {
  CITY_SPAN,
  type CityBuilding,
  type CityLocation,
  type CityPoint,
  type CityRoad,
  type CityVector,
} from './types'

const PLANET = 'https://tiles.openfreemap.org/planet'
const CREDIT = 'OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors (ODbL)'
const ZOOM = 14
const SIZE = 2 ** ZOOM
const HALF = CITY_SPAN / 2
const RAD = Math.PI / 180
const METRES = 6371008.8 * RAD
const MAX_TILE = 4 * 1024 * 1024
const MAX_BYTES = 16 * 1024 * 1024
const DENSE = 'This square exceeds the city detail limit. Try a less dense location.'

type Polygon = CityPoint[][]
type Box = [west: number, south: number, east: number, north: number]
type Tags = VectorTileFeature['properties']
type Tile = { x: number; y: number; data: Uint8Array }
const rounded = (value: number) => Math.round(value * 100) / 100
const tileY = (lat: number) => (SIZE / 2) * (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI)

/** Use the terrain grid's equirectangular metre scale, including at the
 * date line. Wrap the request column only, keeping local x continuous. */
function coverage({ lat, lng }: CityLocation) {
  if (!(lat >= -85.05112878 + HALF / METRES && lat <= 85.05112878 - HALF / METRES && lng >= -180 && lng <= 180))
    throw new Error('Choose a 1 km square inside the Web Mercator map.')
  const horizontal = METRES * Math.cos(lat * RAD)
  const x0 = ((lng + 180) * SIZE) / 360
  const radius = (HALF * SIZE) / (360 * horizontal)
  const east = (x: number) => rounded((((x - x0) * 360) / SIZE) * horizontal)
  const north = (y: number) => rounded((Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / SIZE))) / RAD - lat) * METRES)
  const tiles = []
  for (let x = Math.floor(x0 - radius); x < x0 + radius; x++) {
    for (let y = Math.floor(tileY(lat + HALF / METRES)); y < tileY(lat - HALF / METRES); y++) {
      // The MVT buffer repeats shapes in neighbouring tiles. Assign each
      // tile only its share of the square before joining the cut polygons.
      const box: Box = [
        Math.max(-HALF, east(x)),
        Math.max(-HALF, north(y + 1)),
        Math.min(HALF, east(x + 1)),
        Math.min(HALF, north(y)),
      ]
      if (box[0] >= box[2] || box[1] >= box[3]) continue
      const project = (p: { x: number; y: number }, extent: number): CityPoint => [
        east(x + p.x / extent),
        north(y + p.y / extent),
      ]
      tiles.push({ x: (x + SIZE) % SIZE, y, box, project })
    }
  }
  // Usually 1–4 tiles. Near the Mercator latitude limit even a 1 km
  // square can intersect six rows and six columns.
  if (tiles.length > 36) throw new Error(DENSE)
  return tiles
}

function bounds(outer: CityPoint[]): Box {
  let left = Infinity,
    bottom = Infinity,
    right = -Infinity,
    top = -Infinity
  for (const [x, y] of outer) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    bottom = Math.min(bottom, y)
    top = Math.max(top, y)
  }
  return [left, bottom, right, top]
}

function crop(rings: Polygon, [w, s, e, n]: Box): Polygon[] {
  const outer = rings[0]
  if (!outer || outer.length < 4) return []
  const [left, bottom, right, top] = bounds(outer)
  if (right <= w || left >= e || top <= s || bottom >= n) return []
  // Most buildings are entirely within the tile. Flip the MVT winding
  // when converting from south-positive tile rows to north-positive y.
  if (left >= w && right <= e && bottom >= s && top <= n) return [rings.map((ring) => ring.reverse())]
  return clipping.intersection(rings, [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ])
}

function onSeam(rings: Polygon, [w, s, e, n]: Box) {
  return rings[0].some(
    ([x, y]) => (x === w && w > -HALF) || (x === e && e < HALF) || (y === s && s > -HALF) || (y === n && n < HALF),
  )
}

function roof(tags: Tags): Omit<CityBuilding, 'rings'> | undefined {
  const base = Math.max(0, Number(tags.render_min_height ?? 0))
  const height = Number(tags.height ?? tags.render_height ?? 5)
  if (!(height > base && height <= 1200)) return
  // OpenMapTiles only publishes a rendering height. It may use a 5 m
  // default or ceil(levels × 3.66 m). Conservatively flag both patterns,
  // even if a tagged height could round to the same value.
  const estimated = tags.height == null && (height === 5 || Math.ceil(Math.round(height / 3.66) * 3.66) === height)
  return {
    height,
    estimated,
    ...(base ? { baseHeight: base } : {}),
    ...(typeof tags.name === 'string' ? { name: tags.name } : {}),
  }
}

function area(rings: Polygon) {
  let sum = 0
  for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1],
        b = ring[i]
      sum += a[0] * b[1] - b[0] * a[1]
    }
  }
  return Math.abs(sum) / 2
}

/** hide_3d normally marks an outline superseded by parts. In some
 * complexes the outline itself describes the only mapped podium.
 * Recover its actual footprint and height only when the tower lacks a
 * supporting part, the heights match (roof rounds up, base down) and
 * the outline covers ≥95% of the tower despite MVT quantization. */
function* restorePodiums(buildings: CityBuilding[], outlines: CityBuilding[]) {
  if (!outlines.length) return
  const indexed = (part: CityBuilding) => ({ part, box: bounds(part.rings[0]) })
  const visible = buildings.map(indexed)
  const hidden = outlines.filter((part) => !part.baseHeight).map(indexed)
  for (const {
    part,
    box: [w, s, e, n],
  } of visible) {
    const base = part.baseHeight
    if (!base) continue
    yield
    const overlaps = ([left, bottom, right, top]: Box) => left < e && right > w && top > s && bottom < n
    const matches = hidden.filter(({ part: p, box }) => p.height >= base && p.height <= base + 1 && overlaps(box))
    if (!matches.length) continue
    const supported = visible.some(
      ({ part: p, box }) =>
        (p.baseHeight ?? 0) < base &&
        p.height >= base &&
        overlaps(box) &&
        clipping.intersection(part.rings, p.rings).length > 0,
    )
    if (supported) continue
    const target = area(part.rings) * 0.95
    const podium = matches.find(
      ({ part: p }) =>
        target > 0 && clipping.intersection(part.rings, p.rings).reduce((sum, rings) => sum + area(rings), 0) >= target,
    )
    if (podium) {
      buildings.push(podium.part)
      visible.push(podium)
    }
  }
}

// These are illustrative road widths in metres. Exclude rail, transit,
// ferry, tunnel, indoor and construction lines from the street overlay.
const WIDTH: Record<string, number> = {
  motorway: 12,
  trunk: 11,
  primary: 10,
  secondary: 9,
  tertiary: 8,
  minor: 6,
  service: 4,
  track: 3,
  path: 1.8,
}
const GREEN = new Set([
  'grass',
  'wood',
  'forest',
  'grassland',
  'meadow',
  'park',
  'garden',
  'recreation_ground',
  'village_green',
  'pitch',
  'playground',
])

/** Clip each segment parametrically. A path may leave the square and
 * re-enter, so never join clipped pieces across an out-of-bounds vertex. */
function roads(points: CityPoint[], box: Box, width: number, seen: Set<string>, out: CityRoad[]) {
  let part: CityPoint[] = []
  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1],
      end = points[i]
    let low = 0,
      high = 1
    for (let d = 0; d < 2; d++) {
      const delta = end[d] - start[d]
      if (!delta) {
        if (start[d] < box[d] || start[d] > box[d + 2]) high = -1
      } else {
        const a = (box[d] - start[d]) / delta,
          b = (box[d + 2] - start[d]) / delta
        low = Math.max(low, Math.min(a, b))
        high = Math.min(high, Math.max(a, b))
      }
    }
    if (high <= low) continue
    const at = (t: number): CityPoint => [
      rounded(start[0] + (end[0] - start[0]) * t),
      rounded(start[1] + (end[1] - start[1]) * t),
    ]
    const a = at(low),
      b = at(high)
    if (a[0] === b[0] && a[1] === b[1]) continue
    const key = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? a + '|' + b : b + '|' + a
    if (seen.has(key)) continue
    seen.add(key)
    const last = part[part.length - 1]
    if (!last || last[0] !== a[0] || last[1] !== a[1]) {
      part = [a]
      out.push({ points: part, width })
    }
    part.push(b)
  }
}

/** IDs may represent hundreds of distinct footprints with the same tags.
 * Never discard an entire feature because an adjacent tile shares its ID. */
function* decode(location: CityLocation, tiles: readonly Tile[]): Generator<void, CityVector> {
  const grid = coverage(location)
  if (tiles.length !== grid.length) throw new Error('The city map tiles are incomplete.')
  const output: CityVector = { buildings: [], roads: [], parks: [], water: [], credit: CREDIT }
  const seen = new Set<string>()
  const outlines: CityBuilding[] = []
  const cuts = new Map<string, { roof: Omit<CityBuilding, 'rings'>; parts: Polygon[]; target: CityBuilding[] }>()
  let bytes = 0,
    features = 0,
    vertices = 0,
    polygons = 0
  for (const { x, y, box, project } of grid) {
    const tile = tiles.find((item) => item.x === x && item.y === y)
    if (!tile?.data.length) throw new Error('An OpenFreeMap city tile is missing.')
    bytes += tile.data.length
    if (tile.data.length > MAX_TILE || bytes > MAX_BYTES) throw new Error(DENSE)
    const { layers } = new VectorTile(new Pbf(tile.data))
    for (const id of ['building', 'transportation', 'water', 'park', 'landuse', 'landcover']) {
      const layer = layers[id]
      if (!layer) continue
      features += layer.length
      if (features > 60000) throw new Error(DENSE)
      for (let i = 0; i < layer.length; i++) {
        if (i % 64 === 0) yield
        const feature = layer.feature(i)
        const tags = feature.properties
        const category = String(tags.class)
        if (tags.brunnel === 'tunnel' || tags.indoor || feature.extent <= 0) continue
        const road = id === 'transportation'
        if (feature.type !== (road ? 2 : 3)) continue
        const building = id === 'building' ? roof(tags) : undefined
        if (id === 'building' && !building) continue
        if (road && !Number.isFinite(WIDTH[category])) continue
        if ((id === 'landcover' || id === 'landuse') && !GREEN.has(category)) continue
        if (id === 'water' && (category === 'swimming_pool' || tags.intermittent)) continue
        const geometry = feature.loadGeometry()
        for (const line of geometry) vertices += line.length
        if (vertices > 450000) throw new Error(DENSE)
        const convert = (point: { x: number; y: number }) => project(point, feature.extent)
        if (road) {
          for (const line of geometry) roads(line.map(convert), box, WIDTH[category], seen, output.roads)
          continue
        }
        for (const polygon of classifyRings(geometry)) {
          if (++polygons % 64 === 0) yield
          const local = polygon.map((ring) => ring.map(convert))
          for (const rings of crop(local, box)) {
            if (building) {
              const target = tags.hide_3d ? outlines : output.buildings
              if (!onSeam(rings, box)) target.push({ ...building, rings })
              else {
                const key = JSON.stringify([building, Boolean(tags.hide_3d)])
                const group = cuts.get(key) ?? { roof: building, parts: [], target }
                group.parts.push(rings)
                cuts.set(key, group)
              }
            } else if (id === 'water') output.water.push(rings)
            else output.parks.push(rings)
          }
        }
      }
    }
  }
  // Join only seam-crossing parts at the same roof and base. Preserve
  // the podium, tower, and other overlapping parts as separate solids.
  for (const group of cuts.values()) {
    yield
    for (const rings of clipping.union(group.parts)) group.target.push({ ...group.roof, rings })
  }
  if (output.buildings.length + outlines.length > 8000 || output.roads.length > 10000) throw new Error(DENSE)
  yield* restorePodiums(output.buildings, outlines)
  yield
  if (output.water.length > 1) output.water = clipping.union(output.water)
  yield
  if (output.parks.length > 1) output.parks = clipping.union(output.parks)
  return output
}

/** Synchronous decoder for local, uncompressed z14 MVT payloads at canonical XYZ addresses. */
export function parseCityVector(location: CityLocation, tiles: readonly Tile[]): CityVector {
  const steps = decode(location, tiles)
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
}

/** Let a pan, close or new place selection cancel dense live-city work.
 * The offline generator uses the same decoder without the browser waits. */
async function decodeLive(location: CityLocation, tiles: Tile[], signal: AbortSignal) {
  if (typeof window === 'undefined') return parseCityVector(location, tiles)
  const steps = decode(location, tiles)
  let slice = performance.now()
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
    if (performance.now() - slice < 10) continue
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    signal.throwIfAborted()
    slice = performance.now()
  }
}

async function sourceURL(signal: AbortSignal, revision?: string) {
  // The preset generator pins the release. Live calls follow TileJSON.
  if (revision !== undefined) {
    if (!/^[a-zA-Z0-9_-]+$/.test(revision)) throw new Error('Invalid OpenFreeMap release.')
    return PLANET + '/' + revision + '/{z}/{x}/{y}.pbf'
  }
  const response = await fetch(PLANET, { signal })
  if (!response.ok) throw new Error('OpenFreeMap catalogue unavailable (HTTP ' + response.status + ').')
  const { tiles, maxzoom } = await response.json()
  const template = tiles?.[0]
  if (
    typeof template !== 'string' ||
    maxzoom < ZOOM ||
    !template.startsWith(PLANET + '/') ||
    !template.endsWith('/{z}/{x}/{y}.pbf')
  )
    throw new Error('The OpenFreeMap release does not provide city tiles.')
  return template
}

/** No private key or map instance is needed. A failed request cancels
 * its siblings so an incomplete square never looks like empty land. */
export async function cityVector(location: CityLocation, signal: AbortSignal, revision?: string): Promise<CityVector> {
  const grid = coverage(location)
  signal.throwIfAborted()
  const controller = new AbortController()
  const cancel = () => controller.abort(signal.reason)
  signal.addEventListener('abort', cancel, { once: true })
  const deadline = setTimeout(() => controller.abort(new Error('OpenFreeMap city request timed out.')), 30_000)
  try {
    const template = await sourceURL(controller.signal, revision)
    const tiles: Tile[] = []
    let bytes = 0
    async function load() {
      while (grid.length) {
        const { x, y } = grid.pop()!
        const url = template.replace('{z}', String(ZOOM)).replace('{x}', String(x)).replace('{y}', String(y))
        const response = await fetch(url, { signal: controller.signal })
        if (!response.ok) throw new Error('OpenFreeMap city tile unavailable (HTTP ' + response.status + ').')
        if (Number(response.headers.get('Content-Length')) > MAX_TILE) throw new Error(DENSE)
        const data = new Uint8Array(await response.arrayBuffer())
        bytes += data.length
        if (data.length > MAX_TILE || bytes > MAX_BYTES) throw new Error(DENSE)
        tiles.push({ x, y, data })
      }
    }
    await Promise.all(Array.from({ length: Math.min(grid.length, 4) }, load))
    controller.signal.throwIfAborted()
    return await decodeLive(location, tiles, controller.signal)
  } finally {
    controller.abort()
    clearTimeout(deadline)
    signal.removeEventListener('abort', cancel)
  }
}
