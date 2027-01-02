import { expect, it } from 'vitest'
import type { Cloud } from '../cloud'
import type { DetailSource } from '../local/detail/source'
import { FOUND, readSearch, searchCode, withTrees } from './found'
import { gather } from './gather'
import { findGround, groundAt } from './ground'
import { labelReturns, splitTrees } from './trees'

/** The same numbers every time. */
function dice() {
  let state = 7
  return () => (state = (state * 48271) % 2147483647) / 2147483647
}
const slope = (x: number, y: number) => 700 + 0.3 * x + 0.1 * y
const spots = [
  [8, 8, 20],
  [14, 9, 16],
  [9, 16, 24],
  [20, 18, 12],
] as const
/** Cone-shaped crowns over a slope, and whose each return is. */
function stand(terrain: (x: number, y: number) => number) {
  const next = dice()
  const at: number[] = [],
    owner: number[] = [],
    classes: number[] = []
  const add = (x: number, y: number, h: number, tree: number) => {
    at.push(x, y, terrain(x, y) + h)
    owner.push(tree)
    classes.push(h ? 1 : 2)
  }
  for (let i = 0; i < 3000; i++) add(28 * next(), 26 * next(), 0, -1)
  spots.forEach(([x, y, tall], tree) => {
    add(x, y, tall, tree)
    for (let i = 0; i < 1500; i++) {
      const up = 1 - Math.sqrt(next())
      const turn = 2 * Math.PI * next()
      const out = 2 * (1 - up) * Math.sqrt(next())
      add(x + out * Math.cos(turn), y + out * Math.sin(turn), tall * (0.3 + 0.7 * up), tree)
    }
  })
  return { positions: Float32Array.from(at), owner, classes: Uint8Array.from(classes) }
}
const flat = stand(() => 0)
const hill = stand(slope)
const agree = (labels: Int32Array, owner: number[]) => {
  // Trees are numbered by height, the stand in the order of `spots`.
  const byHeight = [2, 3, 1, 4]
  return labels.filter((label, i) => label === (owner[i] < 0 ? -1 : byHeight[owner[i]])).length / owner.length
}

it('finds each crown, its top and its height, and labels its returns', () => {
  const split = splitTrees(flat.positions, null)
  expect(split.trees.map(({ x, y, height }) => [x, y, height])).toEqual([
    [9, 16, 24],
    [8, 8, 20],
    [14, 9, 16],
    [20, 18, 12],
  ])
  expect(agree(labelReturns(split, flat.positions), flat.owner)).toBeGreaterThan(0.99)
})

it.each([
  ['the classes of the file', hill.classes],
  ['the lowest returns', undefined],
])('takes the slope out with %s', (_, classes) => {
  const ground = findGround(hill.positions, classes)
  for (const [x, y] of spots) expect(Math.abs(groundAt(ground, x, y) - slope(x, y))).toBeLessThan(0.4)
  const split = splitTrees(hill.positions, ground)
  expect(split.trees.map(({ height }) => Math.round(height))).toEqual([24, 20, 16, 12])
  expect(agree(labelReturns(split, hill.positions), hill.owner)).toBeGreaterThan(0.98)
})

it('keeps whole trees that have their top in the circle, and no others', () => {
  const split = splitTrees(flat.positions, null, undefined, { x: 8, y: 7, radius: 2 })
  expect(split.trees).toMatchObject([{ x: 8, y: 8, height: 20 }])
  const labelled = labelReturns(split, flat.positions).filter((label) => label === 1).length
  expect(labelled).toBeGreaterThan(1450)
})

it('leaves out trees that are too low, and finds none in bare ground or nothing', () => {
  expect(splitTrees(flat.positions, null, { spacing: 1, minHeight: 18 }).trees).toHaveLength(2)
  for (const positions of [flat.positions.slice(0, 9000), new Float32Array()]) {
    const split = splitTrees(positions, null)
    expect(split.trees).toEqual([])
    expect([...labelReturns(split, Float32Array.of(1, 1, 9))]).toEqual([-1])
  }
})

it('refuses an area that would not fit in memory', () => {
  expect(() => splitTrees(Float32Array.of(0, 0, 60, 3000, 3000, 60), null)).toThrow(/Choose a spot/)
})

const plot = (positions: Float32Array<ArrayBuffer>, more: Partial<Cloud> = {}) =>
  ({
    positions,
    size: 30,
    ids: new Uint32Array(positions.length / 3),
    models: [{ id: 'sat', label: 'A', instance: new Int32Array(positions.length / 3) }],
    ...more,
  }) as Cloud

it('adds the trees as one more model, and stands in for a file that had none', () => {
  const split = splitTrees(flat.positions, null)
  const cloud = plot(flat.positions)
  const found = withTrees(cloud, split)
  expect(withTrees(cloud, null)).toBe(cloud)
  expect(found.models.map(({ id }) => id)).toEqual(['sat', FOUND])
  // The same object each time, so nothing downstream is made again.
  expect(withTrees(cloud, split)).toBe(found)
  const local = { segments: false } as Cloud['local']
  const file = withTrees(plot(flat.positions, { local }), split)
  expect(file.models.map(({ id }) => id)).toEqual([FOUND])
  expect(file.local?.segments).toBe(true)
})

it('reads the returns of the file that reach the circle, coarsest first', async () => {
  const loaded: number[] = []
  const node = (x: number, depth: number, count = 1) => ({
    box: [x, 0, 0, x + 10, 30, 30] as [number, number, number, number, number, number],
    depth,
    count,
    parent: -1,
  })
  const source: DetailSource = {
    nodes: [node(10, 2), node(0, 1), node(200, 1), node(0, 0, 0)],
    count: 3,
    async load(n) {
      loaded.push(n)
      return plot(Float32Array.of(12, 12, n + 1, 90, 90, 5, 11, 11, 44), { classification: Uint8Array.of(n, 9, 7) })
    },
    release: () => undefined,
  }
  const overview = plot(Float32Array.of(11, 11, 9, 29, 29, 9), { classification: Uint8Array.of(5, 6) })
  const signal = new AbortController().signal
  const { positions, classes } = await gather(overview, source, { x: 10, y: 10, radius: 5 }, signal)
  expect(loaded).toEqual([1, 0])
  expect([...positions]).toEqual([11, 11, 9, 12, 12, 2, 12, 12, 1])
  expect([...classes!]).toEqual([5, 1, 0])
  const stopped = AbortSignal.abort()
  await expect(gather(overview, source, null, stopped)).rejects.toThrow()
})

it('keeps a search in a link, and refuses one that does not fit the plot', () => {
  const plot = { size: 50 }
  for (const search of [
    { spot: { x: 12.25, y: 40, radius: 15 }, spacing: 1.2, minHeight: 5 },
    { spot: null, spacing: 1, minHeight: 3 },
  ])
    expect(readSearch(plot, '#v=1' + searchCode(search))).toEqual(search)
  for (const bad of [
    '',
    'all',
    'all,1',
    'all,9,3',
    '60,2,15,1,3',
    '5,5,500,1,3',
    '5,,15,1,3',
    'x,5,15,1,3',
    '5,5,15,1,0',
  ])
    expect(readSearch(plot, '#trees=' + bad)).toBeNull()
  expect(readSearch({ size: 900 }, '#trees=all,1,3')).toBeNull()
  expect(readSearch(plot, '#v=1')).toBeNull()
})
