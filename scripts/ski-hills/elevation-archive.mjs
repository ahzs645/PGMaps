// One elevation archive (PMTiles) for a hill saved on the phone: the ground the game draws, its coarser surroundings,
// then the mountains to the horizon. build-field-files.mjs writes it; a hill opened online streams the website's terrain.
import { resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { encode } from 'fast-png'
import { tsImport } from 'tsx/esm/api'

const root = resolve(import.meta.dirname, '../..')
const TILE = 256
const MIN_ZOOM = 8
const shared = (file) => tsImport(resolve(root, file), import.meta.url)

/** The mountains round the hill, 48 m to a cell (`scripts/ski-hills/build_land.py`, which describes the file). */
export function readLand(file) {
  const [version, zoom, left, top, columns, rows] = Array.from({ length: 6 }, (_, i) => file.readInt32LE(i * 4))
  if (version !== 1) throw Error('Unknown land file. Run scripts/ski-hills/build_land.py')
  const width = columns * TILE
  const height = rows * TILE
  const coded = inflateSync(file.subarray(24))
  const cells = width * height
  if (coded.length !== cells * 2) throw Error('The land file is cut short')
  const heights = new Int16Array(cells)
  for (let i = 0; i < cells; i++) {
    const zigzag = coded[i] | (coded[cells + i] << 8)
    const x = i % width
    const west = x ? heights[i - 1] : 0
    const north = i >= width ? heights[i - width] : 0
    const corner = x && i >= width ? heights[i - width - 1] : 0
    heights[i] = ((zigzag >> 1) ^ -(zigzag & 1)) + west + north - corner
  }
  /** By Web Mercator place, 0 to 1. */
  function at(mx, my) {
    const fx = Math.min(width - 1.001, Math.max(0, mx * TILE * 2 ** zoom - left * TILE - 0.5))
    const fy = Math.min(height - 1.001, Math.max(0, my * TILE * 2 ** zoom - top * TILE - 0.5))
    const x = Math.floor(fx)
    const y = Math.floor(fy)
    const u = fx - x
    const v = fy - y
    const i = y * width + x
    return (
      (heights[i] * (1 - u) + heights[i + 1] * u) * (1 - v) +
      (heights[i + width] * (1 - u) + heights[i + width + 1] * u) * v
    )
  }
  return { zoom, left, top, columns, rows, at }
}

/** Over this many metres the package's ground gives way to the mountains round it. */
const BLEND_M = 1200

/** One archive for the whole view: the exact ground the game draws on the hill, its coarser surroundings, then the
 * mountains to the horizon. One source, so the ground never changes under the map as it moves or as a signal comes
 * and goes. Offline packs' Terrarium format. */
export async function elevationArchive(files, far) {
  const [{ Terrain }, { Land, Surroundings }, { HillProjection }, { pmtilesPrefix, pmtilesTileId }] = await Promise.all(
    [
      'vendor/hart-ski-hill/src/terrain/terrain.ts',
      'vendor/hart-ski-hill/src/terrain/surroundings.ts',
      'vendor/hart-ski-hill/src/hill/projection.ts',
      'src/lib/offlinePacks/pmtiles.ts',
    ].map(shared),
  )
  const meta = JSON.parse(files['hill.json'])
  const buffer = (name) => {
    const b = files[name]
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
  }
  const terrain = new Terrain(meta.terrain, buffer(meta.terrain.file))
  const around = new Surroundings(meta.surroundings, buffer(meta.surroundings.file), terrain.baseElevation)
  const land = new Land(terrain, around)
  const projection = new HillProjection(meta.terrain.utm)
  const xOf = (lon) => (lon + 180) / 360
  const yOf = (lat) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2
  const lonOf = (mx) => mx * 360 - 180
  const latOf = (my) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180) / Math.PI
  const { west, south, east, north } = meta.terrain.bounds
  const metres = (z) => (40075016.7 * Math.cos((north * Math.PI) / 180)) / (TILE * 2 ** z)

  function elevation(mx, my) {
    const p = projection.toLocal(lonOf(mx), latOf(my))
    const inside = Math.min(
      p.x - around.x,
      around.x + around.spanM - p.x,
      p.z - around.z,
      around.z + around.spanM - p.z,
    )
    if (inside <= 0) return far.at(mx, my)
    const near = land.elevationAt(p.x, p.z)
    if (inside >= BLEND_M) return near
    const t = inside / BLEND_M
    const share = t * t * (3 - 2 * t)
    return near * share + far.at(mx, my) * (1 - share)
  }

  const tiles = []
  function add(z, x, y, heights) {
    const data = new Uint8Array(TILE * TILE * 3)
    // A height a hundredth of a cell out cannot be seen, and noise below that would double the file. The hill is exact.
    const step = z > aroundZoom ? 1 : 2 ** Math.round(Math.log2(metres(z) * 2.56))
    heights.forEach((metresUp, i) => {
      const value = Math.round(((metresUp + 32768) * 256) / step) * step
      data[i * 3] = value >> 16
      data[i * 3 + 1] = value >> 8
      data[i * 3 + 2] = value
    })
    tiles.push({
      id: pmtilesTileId(z, x, y),
      bytes: encode({ data, width: TILE, height: TILE, channels: 3, depth: 8 }),
    })
  }
  function sample(z, x, y) {
    const n = TILE * 2 ** z
    return Float32Array.from({ length: TILE * TILE }, (_, i) =>
      elevation((x * TILE + (i % TILE) + 0.5) / n, (y * TILE + Math.floor(i / TILE) + 0.5) / n),
    )
  }

  // The hill itself, as finely as it is known, with a ring of tiles beyond its edge.
  const maxZoom = Math.floor(Math.log2(metres(0) / terrain.pixelSize))
  // The package's coarser surroundings, to the zoom their cells are worth.
  const aroundZoom = Math.min(maxZoom, Math.floor(Math.log2(metres(0) / (around.cellM / 2))))
  const cornersOf = [0, 1].flatMap((i) =>
    [0, 1].map((j) => projection.toLngLat(around.x + i * around.spanM, around.z + j * around.spanM)),
  )
  const square = {
    west: Math.min(...cornersOf.map((p) => p.lon)),
    east: Math.max(...cornersOf.map((p) => p.lon)),
    south: Math.min(...cornersOf.map((p) => p.lat)),
    north: Math.max(...cornersOf.map((p) => p.lat)),
  }
  for (let z = far.zoom + 1; z <= maxZoom; z++) {
    const n = 2 ** z
    const box = z <= aroundZoom ? square : { west, south, east, north }
    const ring = z <= aroundZoom ? 0 : 1
    for (let y = Math.floor(yOf(box.north) * n) - ring; y <= Math.floor(yOf(box.south) * n) + ring; y++)
      for (let x = Math.floor(xOf(box.west) * n) - ring; x <= Math.floor(xOf(box.east) * n) + ring; x++)
        add(z, x, y, sample(z, x, y))
  }
  // The mountains, and each coarser zoom averaged from the one below it so far slopes stay smooth.
  let level = new Map()
  for (let y = far.top; y < far.top + far.rows; y++)
    for (let x = far.left; x < far.left + far.columns; x++) level.set(x + '/' + y, sample(far.zoom, x, y))
  for (let z = far.zoom; ; z--) {
    for (const [key, heights] of level) add(z, ...key.split('/').map(Number), heights)
    if (z === MIN_ZOOM) break
    const parents = new Map()
    for (const key of level.keys()) {
      const [x, y] = key.split('/').map((v) => Number(v) >> 1)
      parents.set(x + '/' + y, undefined)
    }
    const n = TILE * 2 ** (z - 1)
    for (const key of parents.keys()) {
      const [px, py] = key.split('/').map(Number)
      const heights = new Float32Array(TILE * TILE)
      for (let i = 0; i < heights.length; i++) {
        const cx = (i % TILE) * 2
        const cy = Math.floor(i / TILE) * 2
        const child = level.get(px * 2 + (cx >= TILE ? 1 : 0) + '/' + (py * 2 + (cy >= TILE ? 1 : 0)))
        // A parent can reach past the land: carry its edge on rather than drop to the sea.
        if (!child) {
          heights[i] = far.at((px * TILE + cx / 2 + 0.5) / n, (py * TILE + cy / 2 + 0.5) / n)
          continue
        }
        const at = (cy % TILE) * TILE + (cx % TILE)
        heights[i] = (child[at] + child[at + 1] + child[at + TILE] + child[at + TILE + 1]) / 4
      }
      parents.set(key, heights)
    }
    level = parents
  }
  tiles.sort((a, b) => a.id - b.id)
  const metadata = Buffer.from(
    JSON.stringify({ name: meta.id, encoding: 'terrarium', attribution: '© NRCan, © Mapterhorn' }),
  )
  const n = 2 ** far.zoom
  const prefix = pmtilesPrefix(
    tiles.map(({ id, bytes }) => ({ id, length: bytes.length })),
    {
      tileType: 'png',
      minZoom: MIN_ZOOM,
      maxZoom,
      bounds: [
        lonOf(far.left / n),
        latOf((far.top + far.rows) / n),
        lonOf((far.left + far.columns) / n),
        latOf(far.top / n),
      ],
      metadataLength: metadata.length,
    },
  )
  return Buffer.concat([prefix, metadata, ...tiles.map((t) => t.bytes)])
}
