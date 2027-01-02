import { expect, it } from 'vitest'
import { channelFor } from '../attributes'
import type { Cloud } from '../cloud'
import type { DetailNode } from '../local/detail/source'
import { NO_FILTERS, type Bounds } from '../sceneData'
import { tileMaker, type Choice, type Look } from './tiles'
import { keep } from './useDetail'
import { childrenOf, chooseNodes, clippedAway } from './viewNodes'

const node = (x: number, size: number, count: number, parent = -1): DetailNode => ({
  box: [x, 0, 0, x + size, size, size],
  count,
  parent,
  depth: parent < 0 ? 0 : 1,
})
const nodes = [node(0, 20, 100), node(20, 20, 100), node(0, 10, 50, 0), node(10, 10, 50, 0), node(20, 10, 50, 1)]
const choose = (scale: (box: Bounds) => number | null, limit: number, hidden?: (box: Bounds) => boolean) =>
  chooseNodes(nodes, childrenOf(nodes), scale, limit, hidden)

it('takes the largest pieces on the screen first, and children only with their parent', () => {
  const near = ([x]: Bounds) => (x < 20 ? 20 : 10)
  expect(choose(near, 1000)).toEqual([0, 1, 2, 3])
  expect(choose(near, 150)).toEqual([0])
  expect(choose(near, 0)).toEqual([])
  expect(choose(() => 1, 1000)).toEqual([])
  // Out of view takes its children with it.
  expect(choose(([x]) => (x < 20 ? null : 20), 1000)).toEqual([1, 4])
})
it('reads nothing that the clip box removes whole', () => {
  const plot = { size: 40, heightRange: [0, 20] } as unknown as Cloud
  const box = { low: [0, 0, 0], high: [12, 40, 20] } as {
    low: [number, number, number]
    high: [number, number, number]
  }
  expect(choose(() => 20, 1000, clippedAway(plot, { ...box, keep: 'inside' })).sort()).toEqual([0, 2, 3])
  expect(choose(() => 20, 1000, clippedAway(plot, { ...box, keep: 'outside' })).sort()).toEqual([0, 1, 3, 4])
})
it('lets go of the oldest pieces out of view', () => {
  const piece = { ids: new Uint32Array(10) } as Cloud
  const held = new Map([1, 2, 3].map((id) => [id, piece]))
  expect([...keep(held, 4, piece, [1, 4], 20).keys()]).toEqual([1, 4])
  expect([...keep(held, 4, piece, [1, 2, 3, 4], 20).keys()]).toEqual([1, 2, 3, 4])
})
it('filters a piece as the overview, keeps its positions for a new colour and its rows for a pick', () => {
  const model = { id: 'm', label: 'M', instance: new Int32Array(3).fill(1) }
  const piece = {
    size: 10,
    heightRange: [0, 50],
    ids: new Uint32Array(3),
    positions: Float32Array.from([1, 1, 2, 2, 2, 12, 3, 3, 22]),
    models: [model],
  } as unknown as Cloud
  const channel = channelFor(piece, model, 'height')
  const choice: Choice = { filters: { ...NO_FILTERS, height: [10, 50] }, model: '', filterBy: 'height', outlines: null }
  const look: Look = { channel, model: 'm', ramp: 'Forest', reverse: false, range: [0, 50], dim: false }
  const make = tileMaker()
  const first = make(piece, choice, look, 1000)
  expect([...first.rows].sort()).toEqual([1, 2])
  expect(first.positions).toHaveLength(6)
  const second = make(piece, choice, { ...look, reverse: true }, 2000)
  expect(second.positions).toBe(first.positions)
  expect(second.colors).not.toEqual(first.colors)
  expect(make(piece, { ...choice, filters: NO_FILTERS }, look, 0).positions).toHaveLength(9)
})
