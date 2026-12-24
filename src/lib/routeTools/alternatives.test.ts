import { describe, expect, it } from 'vitest'
import { alternativeRoutes, joiningSnaps } from './alternatives'
import { forksAlong } from './forks'
import { localFrame, type LngLat } from './geometry'
import type { NetworkLine } from './lineNetwork'
import { buildSnapNetwork, routeBetween } from './snapping'

const frame = localFrame([-122.8, 53.9])
const at = (x: number, y: number): LngLat => frame.toLngLat(x, y)
const line = (name: string, points: [number, number][], direction: -1 | 0 | 1 = 0): NetworkLine => ({
  name,
  direction,
  path: points.map(([x, y]) => at(x, y)),
})
// Two trailheads joined over a hill, round it, and by a long way through the valley.
const lines = [
  line('West access', [
    [-200, 0],
    [0, 0],
  ]),
  line('Hill', [
    [0, 0],
    [500, 0],
    [1000, 0],
  ]),
  line('Lake', [
    [0, 0],
    [0, -300],
    [1000, -300],
    [1000, 0],
  ]),
  line('Valley', [
    [0, 0],
    [0, 700],
    [1000, 700],
    [1000, 0],
  ]),
  line('East access', [
    [1000, 0],
    [1200, 0],
  ]),
  // A path beside the start that joins nothing.
  line('Garden', [
    [-205, 30],
    [-205, 60],
  ]),
]
const climbOf = (edge: { name: string }) => (edge.name === 'Hill' ? 90 : edge.name === 'Lake' ? 10 : 40)

describe('alternative routes', () => {
  const net = buildSnapNetwork(lines)
  const [join] = joiningSnaps(net, at(-204, 32), at(1200, 5), 250)

  it('joins both places on the connected trails, not the nearer path that leads nowhere', () => {
    expect(join.from.name).toBe('West access')
    expect(join.to.name).toBe('East access')
    expect(joiningSnaps(net, at(-204, 32), at(5000, 0), 250)).toEqual([])
  })

  it('offers each different way once, shortest first', () => {
    const routes = alternativeRoutes(net, join.from, join.to, { climbOf })
    expect(routes.map((r) => r.names[1])).toEqual(['Hill', 'Lake', 'Valley'])
    expect(routes.map((r) => Math.round(r.metres / 10) * 10)).toEqual([1400, 2000, 2800])
    for (const { path, metres, steps } of routes) {
      expect(steps.reduce((sum, step) => sum + step.to - step.from, 0)).toBeCloseTo(metres, 6)
      expect(path[0]).not.toEqual(path.at(-1))
    }
    expect(alternativeRoutes(net, join.from, join.to, { climbOf, detour: 1 })).toHaveLength(1)
    expect(alternativeRoutes(net, join.from, join.to, { count: 2 })).toHaveLength(2)
  })

  it('weighs climb only when asked and keeps one-way trails one way', () => {
    expect(routeBetween(net, join.from, join.to)!.names[1]).toBe('Hill')
    const easy = routeBetween(net, join.from, join.to, { cost: (e) => e.length + 40 * climbOf(e) })!
    expect(easy.names[1]).toBe('Lake')
    expect(Math.round(easy.metres / 10) * 10).toBe(2000)
    const oneWay = buildSnapNetwork(lines.map((l) => (l.name === 'Hill' ? { ...l, direction: -1 as const } : l)))
    const [pair] = joiningSnaps(oneWay, at(-200, 0), at(1200, 0), 250)
    const names = alternativeRoutes(oneWay, pair.from, pair.to).map((r) => r.names[1])
    expect(names).toEqual(['Lake', 'Valley'])
  })
})

describe('forks along a route', () => {
  it('announces real choices with the way to go, and not seams, stubs or a second copy of the trail', () => {
    const net = buildSnapNetwork([
      ...lines,
      line('Bend', [
        [0, -150],
        [-10, -150],
      ]),
      // Another provider's copy, a few metres to the side but sharing the junction.
      line('West access copy', [
        [0, 0],
        [-190, 12],
      ]),
    ])
    const path: LngLat[] = [at(-200, 0), at(0, 0), at(0, -150), at(0, -300), at(1000, -300), at(1000, 0), at(1200, 0)]
    const forks = forksAlong(net.network.geometry, path)
    expect(forks.map(({ along, turn, name }) => [Math.round(along), turn, name])).toEqual([
      [200, 'right', 'Lake'],
      [1800, 'right', 'East access'],
    ])
    const back = forksAlong(net.network.geometry, [...path].reverse())
    expect(back.map((f) => [f.turn, f.name])).toEqual([
      ['left', 'Lake'],
      ['left', 'West access'],
    ])
    expect(forksAlong(net.network.geometry, [at(-200, 0), at(0, 0), at(500, 0), at(1000, 0)])[0].turn).toBe('straight')
  })
})
