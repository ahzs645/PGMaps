import { expect, it } from 'vitest'
import { restorationLas } from '../../../../../../tests/fixtures/restoration'
import { LOCAL_DRAW_LIMIT, openLocal } from '../localCloud'
import type { Cloud } from '../../cloud'
import type { DetailReader } from './serve'
import { pointTree, shuffle } from './tree'

const inside = (box: readonly number[], p: ArrayLike<number>) =>
  [0, 1, 2].every((axis) => p[axis] >= box[axis] && p[axis] <= box[axis + 3])

it('gives every row to one node, parents first, inside boxes that hold their children', () => {
  const n = 5000
  // A wide plot with low relief, and a stack of identical returns that no split can part.
  const xyz = Float32Array.from({ length: n * 3 }, (_, i) =>
    i < 900 ? 7 : ((i * 7919) % 10007) / (i % 3 === 2 ? 1000 : 50),
  )
  const read = (row: number, into: Float32Array | Float64Array) => {
    for (let axis = 0; axis < 3; axis++) into[axis] = xyz[3 * row + axis]
  }
  const order = Uint32Array.from({ length: n }, (_, row) => row)
  const rows = shuffle(order.slice())
  expect(rows).toEqual(shuffle(order.slice()))
  expect(rows).not.toEqual(order)
  const nodes = pointTree(rows, read, 100)
  expect(nodes.reduce((sum, { count }) => sum + count, 0)).toBe(n)
  expect(rows.slice().sort()).toEqual(order)
  const taken = new Uint8Array(n)
  const p = new Float32Array(3)
  nodes.forEach(({ box, count, start, parent, depth }, index) => {
    expect(parent).toBeLessThan(index)
    expect(depth).toBe(parent < 0 ? 0 : nodes[parent].depth + 1)
    for (const row of rows.subarray(start, start + count)) {
      taken[row]++
      read(row, p)
      expect(inside(box, p)).toBe(true)
    }
    if (parent >= 0) expect(inside(nodes[parent].box, box) && inside(nodes[parent].box, box.slice(3))).toBe(true)
  })
  expect(taken.every((times) => times === 1)).toBe(true)
  expect(pointTree(new Uint32Array(), read)).toEqual([])
})

/** Formats 6 with a varied position for each return, and some withheld. */
function forest(count: number) {
  const base = restorationLas({ modern: true })
  const head = new DataView(base.buffer)
  const offset = head.getUint32(96, true),
    width = head.getUint16(105, true)
  const bytes = new Uint8Array(offset + width * count)
  const view = new DataView(bytes.buffer)
  bytes.set(base.subarray(0, offset))
  view.setBigUint64(247, BigInt(count), true)
  for (let i = 0; i < count; i++) {
    const at = offset + i * width
    bytes.set(base.subarray(offset, offset + width), at)
    for (let axis = 0; axis < 3; axis++)
      view.setInt32(at + 4 * axis, head.getInt32(offset + 4 * axis, true) + ((i * (axis + 7919)) % 9973), true)
    view.setUint16(at + 12, i % 65536, true)
    bytes[at + 15] = i % 1000 === 3 ? 4 : 0
  }
  return new File([bytes], 'forest.las')
}

it('adds up to every return of the file that is not withheld, in the frame of the overview', async () => {
  const n = LOCAL_DRAW_LIMIT + 90000
  const noLaz = async (): Promise<never> => {
    throw Error('Plain LAS must not start the LAZ decoder')
  }
  const { cloud, detail } = await openLocal(forest(n), { normalized: false }, noLaz)
  const seen = new Uint8Array(n)
  const mark = (part: Cloud) =>
    part.ids.forEach((id, i) => {
      seen[id]++
      if (part.intensity![i] !== id % 65536) throw Error('A return lost its attributes.')
    })
  mark(cloud)
  const { nodes, count, read } = detail as DetailReader
  expect(count).toBe(n - LOCAL_DRAW_LIMIT - n / 1000)
  for (const [index, node] of nodes.entries()) {
    const part = await read(index, new AbortController().signal)
    expect(part.ids).toHaveLength(node.count)
    for (const key of ['origin', 'size', 'crs', 'id', 'source', 'heightRange', 'local'] as const)
      expect(part[key]).toEqual(cloud[key])
    expect(Object.keys(part).sort()).toEqual(Object.keys(cloud).sort())
    expect(part.models.map(({ id, label }) => [id, label])).toEqual(cloud.models.map(({ id, label }) => [id, label]))
    for (let i = 0; i < part.ids.length; i++)
      if (!inside(node.box, part.positions.subarray(3 * i, 3 * i + 3))) throw Error('A return is outside its box.')
    mark(part)
  }
  for (let id = 0; id < n; id++)
    if (seen[id] !== (id % 1000 === 3 ? 0 : 1)) throw Error('Return ' + id + ': ' + seen[id])
}, 30000)

it('has no more to give for a file that fits in its overview', async () => {
  const opened = await openLocal(new File([restorationLas().slice()], 'plot.las'), { normalized: false }, () =>
    Promise.reject(Error('No decoder')),
  )
  expect(opened.detail).toBeUndefined()
})
