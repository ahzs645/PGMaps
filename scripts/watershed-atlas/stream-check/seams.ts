/** Controlled boundary experiment. Split identical 1 m terrain, route each window, score disjoint cores. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fromArrayBuffer } from 'geotiff'
import { downstream, MISSING } from '../../../src/lib/watershed/flow'
import type { SurfaceGrid } from '../../../src/lib/watershed/surfaceGrid'
import { terrainNetwork } from '../../../src/lib/watershed/terrainScreen'

const pairs = [
  ['093g058_3_2_4', '093g058_4_1_3'],
  ['093g058_3_2_4', '093g058_3_2_2'],
  ['093g058_3_2_2', '093g058_1_4_4'],
  ['093j049_4_3_1', '093j049_4_3_2'],
  ['093j058_2_4_2', '093j059_1_3_1'],
] as const
const threshold = 10000 // 1 ha, contributing cell included
async function load(name: string): Promise<SurfaceGrid> {
  const file = readFileSync(join(process.argv[2], name + '.tif'))
  const image = await (await fromArrayBuffer(Uint8Array.from(file).buffer)).getImage()
  const [dx, dy] = image.getResolution(),
    [x, y] = image.getOrigin()
  assert(dx === 1 && dy === -1 && image.getGeoKeys().ProjectedCSTypeGeoKey === 3157)
  const width = image.getWidth(),
    height = image.getHeight()
  const raw = await image.readRasters({ samples: [0], interleave: true })
  assert(ArrayBuffer.isView(raw) && raw.length === width * height)
  const missing = image.getGDALNoData()
  return {
    origin: [x + 0.5, y - 0.5],
    width,
    height,
    cellM: 1,
    values: Float64Array.from(raw, (z) => (z === missing ? NaN : z)),
  }
}
function combine(a: SurfaceGrid, b: SurfaceGrid) {
  const left = Math.min(a.origin[0], b.origin[0]),
    top = Math.max(a.origin[1], b.origin[1])
  const width = Math.max(...[a, b].map((g) => g.origin[0] - left + g.width))
  const height = Math.max(...[a, b].map((g) => top - g.origin[1] + g.height))
  const grid: SurfaceGrid = {
    origin: [left, top],
    width,
    height,
    cellM: 1,
    values: new Float64Array(width * height).fill(NaN),
  }
  // Keep the first valid value in any overlap. Both methods see exactly the same samples.
  for (const g of [a, b]) {
    const x = g.origin[0] - left,
      y = top - g.origin[1]
    assert(Number.isInteger(x) && Number.isInteger(y))
    for (let r = 0; r < g.height; r++)
      for (let c = 0; c < g.width; c++) {
        const i = (y + r) * width + x + c
        if (!Number.isFinite(grid.values[i])) grid.values[i] = g.values[r * g.width + c]
      }
  }
  return grid
}
function windowGrid(g: SurfaceGrid, x: number, y: number, width: number, height: number): SurfaceGrid {
  const values = new Float64Array(width * height)
  for (let r = 0; r < height; r++) {
    const offset = (y + r) * g.width + x
    values.set(g.values.subarray(offset, offset + width), r * width)
  }
  return { origin: [g.origin[0] + x, g.origin[1] - y], width, height, cellM: 1, values }
}
// Hold the joined routing fixed to isolate accumulation. Each half drains its own ready
// queue, delivering area to the other half even if a path has already crossed the split.
// The arrays are shared in memory. This is a reference test, not a distributed solver.
function replay(ref: ReturnType<typeof terrainNetwork>, eastWest: boolean, split: number) {
  const { grid, directions, accumulation } = ref
  const n = directions.length
  const half = (i: number) => ((eastWest ? i % grid.width : Math.floor(i / grid.width)) < split ? 0 : 1)
  const pending = new Uint8Array(n)
  const area = new Float64Array(n)
  const queues = [new Int32Array(n), new Int32Array(n)]
  const heads = [0, 0]
  const tails = [0, 0]
  const enqueue = (i: number) => {
    const h = half(i)
    queues[h][tails[h]++] = i
  }
  for (let i = 0; i < n; i++) {
    if (directions[i] === MISSING) continue
    area[i] = grid.cellM ** 2
    const j = downstream(directions, grid.width, i)
    if (j >= 0) pending[j]++
  }
  for (let i = 0; i < n; i++) if (area[i] && !pending[i]) enqueue(i)
  let transfers = 0
  let outlets = 0
  while (heads[0] < tails[0] || heads[1] < tails[1]) {
    for (let h = 0; h < 2; h++) {
      while (heads[h] < tails[h]) {
        const i = queues[h][heads[h]++]
        const j = downstream(directions, grid.width, i)
        if (area[i] !== accumulation[i]) assert.fail('upstream area differs at cell ' + i)
        if (j < 0) {
          outlets += area[i]
          continue
        }
        if (half(j) !== h) transfers++
        area[j] += area[i]
        if (--pending[j] === 0) enqueue(j)
      }
    }
  }
  assert.equal(heads[0] + heads[1], n - ref.missing)
  assert.equal(outlets, (n - ref.missing) * grid.cellM ** 2)
  assert(transfers > 0)
  return transfers
}
async function run(first: string, second: string) {
  const g = combine(await load(first), await load(second))
  const ref = terrainNetwork(g)
  const eastWest = g.width > g.height
  const span = eastWest ? g.width : g.height
  const split = Math.floor(span / 2)
  const transfers = replay(ref, eastWest, split)
  for (const padding of [0, 100, 250]) {
    let valid = 0,
      refOn = 0,
      lost = 0,
      added = 0,
      changed = 0,
      changedBeyond100 = 0,
      unflagged = 0,
      refLimited = 0
    for (const [lo, hi] of [
      [0, split],
      [split, span],
    ]) {
      const start = Math.max(0, lo - padding),
        size = Math.min(span, hi + padding) - start
      const x = eastWest ? start : 0,
        y = eastWest ? 0 : start
      const local = windowGrid(g, x, y, eastWest ? size : g.width, eastWest ? g.height : size)
      const net = terrainNetwork(local)
      for (let j = 0; j < local.values.length; j++) {
        const col = x + (j % local.width),
          row = y + Math.floor(j / local.width)
        const along = eastWest ? col : row
        if (along < lo || along >= hi || !Number.isFinite(local.values[j])) continue
        const i = row * g.width + col
        valid++
        const reference = ref.accumulation[i] >= threshold,
          candidate = net.accumulation[j] >= threshold
        if (reference) refOn++
        if (ref.limited[i]) refLimited++
        if (net.accumulation[j] !== ref.accumulation[i]) {
          changed++
          if (Math.abs(along + 0.5 - split) > 100) changedBeyond100++
        }
        if (reference && !candidate) lost++
        if (!reference && candidate) added++
        if (reference !== candidate && !net.limited[j]) unflagged++
      }
    }
    assert.equal(valid, g.values.length - ref.missing)
    console.log(
      [
        first,
        second,
        padding,
        valid,
        refLimited,
        refOn,
        lost,
        added,
        unflagged,
        changed,
        changedBeyond100,
        transfers,
      ].join(','),
    )
  }
}
async function main() {
  console.log(
    'sheet_a,sheet_b,padding_m,valid,reference_limited,reference_ge_1ha,omitted,added,flips_without_local_flag,area_changed,area_changed_over_100m_from_split,replay_transfers',
  )
  for (const [a, b] of pairs) await run(a, b)
}
void main()
