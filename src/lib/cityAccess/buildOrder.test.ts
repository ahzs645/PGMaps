import { describe, expect, it } from 'vitest'
import { buildOrder } from './buildOrder'
import { mulberry32 } from '../trees/treeModel'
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
  it('finds two links that only help together when told they meet', () => {
    const wide = groupArcs(4, [...both(0, 1, 3600), ...both(0, 2, 3600)])
    const ride = { ...shop, times: timesFrom(wide, [[0, 0]]) }
    const links = [
      { km: 1, arcs: both(0, 3, 300) },
      { km: 1, arcs: both(3, 1, 300) },
    ]
    expect(buildOrder(wide, homes, [ride], links).steps).toEqual([])
    const { steps } = buildOrder(wide, homes, [ride], links, { together: [[0, 1]] })
    expect(steps.map((step) => [step.link, step.with, step.km])).toEqual([
      [0, [1], 1],
      [1, [0], 2],
    ])
    expect(steps[0].gain + steps[1].gain).toBeCloseTo(100 * (3000 / 3600))
  })
  it('finds three in a row that do nothing until all are there', () => {
    const wide = groupArcs(5, [...both(0, 1, 3600), ...both(0, 2, 3600)])
    const ride = { ...shop, times: timesFrom(wide, [[0, 0]]) }
    const links = [both(0, 3, 300), both(3, 4, 300), both(4, 1, 300)].map((arcs) => ({ km: 1, arcs }))
    const twos = [
      [0, 1],
      [1, 2],
    ]
    expect(buildOrder(wide, homes, [ride], links, { together: twos }).steps).toEqual([])
    const { steps } = buildOrder(wide, homes, [ride], links, { together: [...twos, [0, 1, 2]] })
    expect(steps.map((step) => [step.link, step.with])).toEqual([
      [0, [1, 2]],
      [1, [0, 2]],
      [2, [0, 1]],
    ])
  })
  it('keeps to single links when a pair is no better, and stops when asked', () => {
    const links = [
      { km: 1, arcs: both(0, 1, 900) },
      { km: 1, arcs: both(0, 2, 900) },
    ]
    const { steps } = buildOrder(graph, homes, [shop], links, { together: [[0, 1]] })
    expect(steps.map((step) => [step.link, step.with])).toEqual([
      [0, undefined],
      [1, undefined],
    ])
    expect(buildOrder(graph, homes, [shop], links, { most: 1 }).steps).toHaveLength(1)
  })
  it('always takes the best left, worked out from scratch', () => {
    const random = mulberry32(3)
    const side = 7
    const streets: Arc[] = []
    for (let i = 0; i < side * side; i++) {
      if (i % side < side - 1) streets.push(...both(i, i + 1, 200 + 400 * random()))
      if (i < side * (side - 1)) streets.push(...both(i, i + side, 200 + 400 * random()))
    }
    const node = () => Math.floor(random() * side * side)
    const links = Array.from({ length: 14 }, () => {
      const [a, b, c] = [node(), node(), node()]
      return { km: 1 + random(), arcs: [...both(a, b, 150), ...both(b, c, 150)] }
    })
    const everywhere = Array.from({ length: side * side }, (_, i) => ({ node: i }))
    const people = everywhere.map(() => Math.ceil(random() * 50))
    const near = everywhere.map(() => true)
    const shops = [0, 24]
    const score = (built: number[]) => {
      const network = groupArcs(side * side, [...streets, ...built.flatMap((link) => links[link].arcs)])
      return shops.map((shop) => timesFrom(network, [[shop, 60]]))
    }
    const rate = (built: number[], more: number[]) => {
      const [before, after] = [score(built), score([...built, ...more])]
      const gain = before.map((times, r) =>
        times.map((time, i) => (time ? (people[i] * (time - after[r][i])) / time : 0)),
      )
      return gain.flatMap((row) => [...row]).reduce((a, b) => a + b, 0) / more.reduce((km, l) => km + links[l].km, 0)
    }
    const { steps } = buildOrder(
      groupArcs(side * side, streets),
      everywhere,
      score([]).map((times) => ({ times, standard: 20, people, near })),
      links,
    )
    const built: number[] = []
    for (const step of steps) {
      const left = links.map((_, link) => link).filter((link) => !built.includes(link))
      const best = Math.max(...left.map((link) => rate(built, [link])))
      expect(rate(built, [step.link])).toBeCloseTo(best, 6)
      expect(step.gain / links[step.link].km).toBeCloseTo(best, 6)
      built.push(step.link)
    }
    expect(steps.length).toBeGreaterThan(5)
  })
  it('leaves people too far to ride out of the gain', () => {
    const { steps } = buildOrder(graph, homes, [{ ...shop, near: [false, true] }], [{ km: 1, arcs: both(0, 1, 900) }])
    expect(steps).toEqual([])
  })
})
