import { readFileSync } from 'node:fs'
import { createLazPerf } from 'laz-perf'
import { expect, it, vi } from 'vitest'
import { describeFile, openLocal } from '../localCloud'
import { openCopc } from './copc'

const load = (name: string) => {
  const data = readFileSync(new URL('../../../../../../tests/fixtures/' + name, import.meta.url))
  return new Uint8Array(data)
}
const options = { normalized: false }
const signal = new AbortController().signal

/**
 * A two-level file from the repository's one-node fixtures. The western tile is the root, and the eastern tile, which
 * lies in one cell of the next level, is reached through a second page of the index.
 */
function layered() {
  const merged = load('compound-wkt2.copc.laz')
  const west = load('regional-copc/synthetic-512000-5971500.copc.laz').slice(1748, 1748 + 2700)
  const east = load('regional-copc/synthetic-512500-5971500.copc.laz').slice(1748, 1748 + 2452)
  const start = 2637
  const bytes = new Uint8Array(start + west.length + east.length + 128)
  bytes.set(merged.subarray(0, start))
  bytes.set(west, start)
  bytes.set(east, start + west.length)
  const view = new DataView(bytes.buffer)
  const page = start + west.length + east.length
  view.setBigUint64(429 + 40, BigInt(page), true)
  view.setBigUint64(429 + 48, 64n, true)
  view.setUint32(243, 0, true)
  const entry = (i: number, key: number[], at: number, size: number, count: number) => {
    key.forEach((value, k) => view.setInt32(page + 32 * i + 4 * k, value, true))
    view.setBigUint64(page + 32 * i + 16, BigInt(at), true)
    view.setInt32(page + 32 * i + 24, size, true)
    view.setInt32(page + 32 * i + 28, count, true)
  }
  entry(0, [0, 0, 0, 0], start, west.length, 272)
  entry(1, [1, 1, 0, 0], page + 64, 64, -1)
  entry(2, [1, 1, 0, 0], start + west.length, east.length, 240)
  entry(3, [2, 2, 0, 0], 0, 0, 0)
  return { bytes, view, page, file: () => new File([bytes], 'stand.copc.laz') }
}
async function open(file: File, limit: number) {
  const { records, full, epsg } = await describeFile(file)
  const record = {
    format: full.pointFormat,
    pointLength: full.pointLength,
    scale: full.scale,
    offset: full.offset,
    models: [],
    extras: [],
    groundId: 0,
  } as const
  return openCopc(file, records, record, { name: file.name, epsg, normalized: false }, await createLazPerf(), limit)
}

it('opens the top levels from slices, and the others one node at a time', async () => {
  const file = layered().file()
  const whole = vi.spyOn(file, 'arrayBuffer')
  const { cloud, detail } = await open(file, 300)
  expect(cloud.ids).toHaveLength(272)
  expect(cloud).toMatchObject({ origin: [512160, 5971600], size: 620, sourceCount: 512, local: { originZ: 700 } })
  expect(detail).toMatchObject({
    count: 240,
    nodes: [
      { count: 240, depth: 0, parent: -1 },
      { count: 0, depth: 1, parent: 0 },
    ],
  })
  const part = await detail!.read(0, signal)
  const [box] = detail!.nodes.map((node) => node.box)
  expect(part.ids).toHaveLength(240)
  expect([...part.ids]).toEqual(Array.from({ length: 240 }, (_, i) => 272 + i))
  for (let i = 0; i < 240; i++)
    for (let axis = 0; axis < 3; axis++) {
      expect(part.positions[3 * i + axis]).toBeGreaterThanOrEqual(box[axis] - 0.01)
      expect(part.positions[3 * i + axis]).toBeLessThanOrEqual(box[axis + 3] + 0.01)
    }
  for (const key of ['origin', 'size', 'crs', 'id', 'source', 'heightRange', 'local'] as const)
    expect(part[key]).toEqual(cloud[key])
  expect(whole).not.toHaveBeenCalled()
  // The same returns as in the file that holds both tiles in one node.
  const merged = await openLocal(new File([load('compound-wkt2.copc.laz')], 'all.copc.laz'), options, createLazPerf)
  expect(merged.detail).toBeUndefined()
  const places = (...xy: (Float64Array | undefined)[]) =>
    xy.flatMap((v) => Array.from({ length: v!.length / 2 }, (_, i) => v![2 * i] + ',' + v![2 * i + 1])).sort()
  expect(places(cloud.xy, part.xy)).toEqual(places(merged.cloud.xy))
})

it('shares a root above the limit between the overview and one node, the same way each time', async () => {
  const file = layered().file()
  const a = await open(file, 100),
    b = await open(file, 100)
  expect(a.cloud.ids).toHaveLength(100)
  expect(a.cloud.ids).toEqual(b.cloud.ids)
  expect(a.detail!.nodes.map(({ count, parent }) => [count, parent])).toEqual([
    [172, -1],
    [240, 0],
    [0, 1],
  ])
  const rest = await a.detail!.read(0, signal)
  expect([...a.cloud.ids, ...rest.ids].sort((x, y) => x - y)).toEqual(Array.from({ length: 272 }, (_, i) => i))
})

it('rejects a damaged index, and an empty part without the others', async () => {
  const { bytes, view, page, file } = layered()
  const node = view.getInt32(page + 64 + 28, true)
  view.setInt32(page + 64 + 28, node - 1, true)
  await expect(open(file(), 300)).rejects.toThrow(/every return/)
  view.setInt32(page + 64 + 28, node, true)
  view.setBigUint64(page + 32 + 16, BigInt(page), true)
  await expect(open(file(), 300)).rejects.toThrow(/Damaged COPC index/)
  view.setBigUint64(page + 32 + 16, BigInt(page + 64), true)
  bytes.fill(0, 2637 + 2700, page)
  const { detail } = await open(file(), 300)
  await expect(detail!.read(0, signal)).rejects.toThrow(/empty/)
  await expect(detail!.read(0, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
})
