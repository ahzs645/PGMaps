import { describe, expect, it } from 'vitest'
import { buildOrder } from './buildOrder'
import { groupArcs, timesFrom, type Arc } from './network'

// The shop is node 0. People live at 1 and 2, each an hour's calm ride away.
const both = (a: number, b: number, cost: number): Arc[] => [
  [a, b, cost],
  [b, a, cost],
]
const graph = groupArcs(3, [...both(0, 1, 3600), ...both(0, 2, 3600)])
const shop = {
  times: timesFrom(graph, [[0, 0]]),
  standard: 20,
  people: [100, 40],
  near: [true, true],
}
const homes = [{ node: 1 }, { node: 2 }]

describe('buildOrder', () => {
  it('puts the most benefit a kilometre first and counts people within the standard', () => {
    const { share, steps } = buildOrder(
      graph,
      homes,
      [shop],
      [
        { km: 4, arcs: both(0, 1, 900) },
        { km: 1, arcs: both(0, 2, 1800) },
      ],
    )
    expect(share).toBe(0)
    expect(steps.map(({ link, km, gain, people }) => [link, km, gain, people])).toEqual([
      [1, 1, 20, 40],
      [0, 5, 75, 100],
    ])
    expect(steps.map((step) => step.share)).toEqual([0, 100 / 140])
  })
  it('does not credit two links with the same ride', () => {
    const { steps } = buildOrder(
      graph,
      homes,
      [shop],
      [
        { km: 1, arcs: both(0, 1, 900) },
        { km: 1, arcs: both(0, 1, 900) },
      ],
    )
    expect(steps.map((step) => step.link)).toEqual([0])
  })
  it('does not find two links that only help together', () => {
    const wide = groupArcs(4, [...both(0, 1, 3600), ...both(0, 2, 3600)])
    const ride = { ...shop, times: timesFrom(wide, [[0, 0]]) }
    const { steps } = buildOrder(
      wide,
      homes,
      [ride],
      [
        { km: 1, arcs: both(0, 3, 300) },
        { km: 1, arcs: both(3, 1, 300) },
      ],
    )
    expect(steps).toEqual([])
  })
  it('leaves people too far to ride out of the gain', () => {
    const { steps } = buildOrder(graph, homes, [{ ...shop, near: [false, true] }], [{ km: 1, arcs: both(0, 1, 900) }])
    expect(steps).toEqual([])
  })
})
