import type { LazPerf } from 'laz-perf'
import { openPointReader } from '@/lib/lidar/pointReader'
import { toMetric } from '@/lib/lidar/sourceGrids'
import { geographic } from '../../imports/coordinates'
import { gridCoordinate, type Cloud } from '../cloud'
import { recordColumns, type RecordFormat } from '../local/detail/records'
import { findGround, groundAt } from '../split/ground'
import { SQUARE, squareOrigin, TILE_CRS, TILE_RETURNS, TILE_SOURCE } from './squares'

/** https://entwine.io/en/latest/entwine-point-tile.html, with the parts that are used here. */
interface Ept {
  bounds: number[]
  points: number
  dataType: string
  hierarchyType: string
}
export interface EptNode {
  key: string
  count: number
  /** Number of its first return, counting through the nodes in the order of their keys. */
  first: number
}
type Read = (path: string) => Promise<ArrayBuffer>

const RADIUS = 6378137
/** Spherical Mercator, as the published cloud is stored. Its metres are longer than real ones here. */
const mercator = ([lon, lat]: number[]): [number, number] => [
  (RADIUS * lon * Math.PI) / 180,
  RADIUS * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)),
]
const metric = (x: number, y: number) =>
  toMetric(((x / RADIUS) * 180) / Math.PI, (Math.atan(Math.sinh(y / RADIUS)) * 180) / Math.PI)
const byKey = (a: string, b: string) => {
  const [p, q] = [a.split('-').map(Number), b.split('-').map(Number)]
  return p[0] - q[0] || p[1] - q[1] || p[2] - q[2] || p[3] - q[3]
}

/** Every node of the cloud, numbered. This one's index is a single page. */
export function numberNodes(hierarchy: Record<string, number>): EptNode[] {
  let first = 0
  return Object.keys(hierarchy)
    .sort(byKey)
    .map((key) => {
      const count = hierarchy[key]
      if (!/^\d+(-\d+){3}$/.test(key) || !Number.isInteger(count) || count < 0)
        throw Error('The index of the published point cloud has changed.')
      const node = { key, count, first }
      first += count
      return node
    })
}

/** West, south, east and north of the square in the cloud's own coordinates, which are turned a little against it. */
function edges([west, south]: readonly number[]) {
  const corners = [0, SQUARE].flatMap((dx) =>
    [0, SQUARE].map((dy) => mercator(geographic([west + dx, south + dy], 'EPSG:' + TILE_CRS))),
  )
  const [x, y] = [0, 1].map((axis) => corners.map((corner) => corner[axis]))
  return [Math.min(...x) - 0.1, Math.min(...y) - 0.1, Math.max(...x) + 0.1, Math.max(...y) + 0.1]
}

/** Nodes that can hold returns of the square. */
export function nodesAt(nodes: readonly EptNode[], bounds: readonly number[], origin: readonly number[]) {
  const square = edges(origin)
  return nodes.filter(({ key, count }) => {
    const [depth, ...cell] = key.split('-').map(Number)
    return (
      count > 0 &&
      [0, 1].every((axis) => {
        const side = (bounds[axis + 3] - bounds[axis]) / 2 ** depth
        const from = bounds[axis] + cell[axis] * side
        return from <= square[axis + 2] && from + side >= square[axis]
      })
    )
  })
}

/** The plot once its returns are in. */
export function squareCloud(
  id: string,
  origin: [number, number],
  columns: ReturnType<typeof recordColumns>,
  n: number,
) {
  const read = columns.finish(n, { origin, originZ: 0, normalized: false, rgbDivisor: 1 })
  const { positions, classification, elevation } = read
  const ground = findGround(positions, classification)
  let [low, high] = [Infinity, -Infinity]
  for (let i = 0; i < n; i++) {
    const k = 3 * i
    const height = elevation![i] - groundAt(ground, positions[k], positions[k + 1])
    positions[k + 2] = gridCoordinate(height)
    low = Math.min(low, height)
    high = Math.max(high, height)
  }
  const cloud: Cloud = {
    id,
    label: 'BC square ' + id,
    crs: TILE_CRS,
    origin,
    size: SQUARE,
    source: TILE_SOURCE,
    sourceCount: n,
    heightRange: [low, high],
    scanDegrees: true,
    ...read,
    userData: undefined,
  }
  return cloud
}

/** At most this many of the files at a time. */
const AT_ONCE = 6

/**
 * One square of the tile, as a plot of its own. Heights are above ground that is fitted to the returns the survey marks
 * as ground. The published cloud holds no tree IDs.
 */
export async function readSquare(
  id: string,
  read: Read,
  createLaz: () => Promise<LazPerf>,
  onRead?: (done: number, of: number) => void,
): Promise<Cloud> {
  const json = async <T>(path: string) => JSON.parse(new TextDecoder().decode(await read(path))) as T
  const [ept, hierarchy] = await Promise.all([
    json<Ept>('ept.json'),
    json<Record<string, number>>('ept-hierarchy/0-0-0-0.json'),
  ])
  const all = numberNodes(hierarchy)
  const { first, count } = all[all.length - 1]
  if (ept.points !== TILE_RETURNS || first + count !== TILE_RETURNS || ept.dataType !== 'laszip')
    throw Error('The published point cloud has changed.')
  const origin = squareOrigin(id)
  const nodes = nodesAt(all, ept.bounds, origin)
  const [w, s, e, n] = edges(origin)
  const laz = await createLaz()
  const rows: { columns: ReturnType<typeof recordColumns>; kept: number } = {
    columns: recordColumns(
      FORMAT,
      nodes.reduce((sum, node) => sum + node.count, 0),
    ),
    kept: 0,
  }
  let done = 0
  const take = async (node: EptNode) => {
    const reader = await openPointReader(new Uint8Array(await read('ept-data/' + node.key + '.laz')), async () => laz)
    try {
      const { header } = reader
      if (header.points !== node.count || header.pointFormat !== FORMAT.format)
        throw Error('The published point cloud has changed.')
      reader.scan((p, view, at, row) => {
        // Most returns of a file are outside, and projecting one is slow.
        if (p.withheld || p.x < w || p.x > e || p.y < s || p.y > n) return
        const [x, y] = metric(p.x, p.y)
        if (x < origin[0] || y < origin[1] || x >= origin[0] + SQUARE || y >= origin[1] + SQUARE) return
        rows.columns.put(rows.kept++, node.first + row, { ...p, x, y }, view, at)
      })
    } finally {
      reader.dispose()
    }
    onRead?.(++done, nodes.length)
  }
  const waiting = nodes.slice()
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let node = waiting.shift(); node; node = waiting.shift()) await take(node)
    }),
  )
  if (!rows.kept) throw Error('The survey has no returns in this square. Choose one further inside the tile.')
  return squareCloud(id, origin, rows.columns, rows.kept)
}

/** How the files of the published cloud are written: LAS 1.2, format 1, with a byte that is not used here. */
const FORMAT: RecordFormat = {
  format: 1,
  pointLength: 29,
  scale: [1, 1, 1],
  offset: [0, 0, 0],
  models: [],
  extras: [],
  groundId: 0,
}
