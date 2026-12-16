import { expect, it } from 'vitest'
import { crownEvidence, higherReturns } from './crownEvidence'
import { treeReturns, type Crown } from './forestScene'

it('counts each tall return once and checks support for every overlapping crown', () => {
  const profile = {
    reach: new Float32Array([2, 1, 1, 1, 0.5, 1, 1, 1]),
    branches: new Float32Array(24).fill(1),
    samples: 0,
  }
  const crowns: Crown[] = [
    [0, 0, 0, 12, 2, profile],
    [1, 0, 0, 8, 1],
    [0, -2, 0, 9, 1],
  ]
  const points = new Int16Array([150, 0, 810, 650, -80, 0, 750, 501, 0, -200, 500, 500, 0, 0, 50, 50, 0, 0, 49, 49])
  const r = crownEvidence(crowns, points, 6)
  expect(r).toMatchObject({ low: 2, tall: 2, outside: 1, unsupported: 1 })
  expect([...r.matched]).toEqual([1, 0, 0, 0, 0])
  expect([...r.support]).toEqual([1, 1, 0])
  const vertices = treeReturns(points, 1, (i, h) => (h <= 5 ? [0, 0, 255] : r.matched[i] ? [255, 0, 0] : [0, 255, 0]))
  expect(vertices).toHaveLength(24)
  expect([...vertices.slice(3, 6)]).toEqual([1, 0, 0])
  expect([...vertices.slice(9, 12)]).toEqual([0, 1, 0])
  expect([...vertices.slice(15, 18)]).toEqual([0, 0, 1])
  expect(() => crownEvidence([], new Int16Array(1), 6)).toThrow(/Incomplete/)
})

it('compares above-ground heights at 1 m resolution and skips missing, inconsistent and out-of-grid samples', () => {
  const points = new Int16Array([
    -90, -50, 3000, 600, 0, -10, 4000, 699, -50, 20, 2000, 1500, 99, 99, 1200, 1399, 100, 0, 3200, 1700,
  ])
  const own = new Int16Array([600, 700, 1600, 1000]),
    other = new Int16Array([100, 200, -32768, 10])
  const { higher, count } = higherReturns(points, own, other)
  expect(count).toBe(1)
  expect([...higher]).toEqual([1, 0, 0, 0, 0])
  expect(() => higherReturns(points, own, other.slice(0, 2))).toThrow(/geometry/)
})
