import { describe, expect, it } from 'vitest'
import { lineMetres, localFrame, type LngLat } from './geometry'
import { buildSnapNetwork, networkCoverage, planLeg, routeBetween, snapToNetwork, STRAIGHT_LEG_LABEL } from './snapping'
import type { NetworkLine } from './lineNetwork'

// A small frame of roads in metres around Prince George, written as positions.
const frame = localFrame([-122.75, 53.92])
const at = (x: number, y: number): LngLat => frame.toLngLat(x, y)
const line = (name: string, points: Array<[number, number]>, direction: -1 | 0 | 1 = 0): NetworkLine => ({
  name,
  direction,
  path: points.map(([x, y]) => at(x, y)),
})

describe('snapping', () => {
  // Main road west to east; a spur north from its middle sharing the vertex at (500, 0); a bridge
  // road that crosses the main road at (800, 0) in the drawing without a shared vertex.
  const main = line('Main FSR', [
    [0, 0],
    [500, 0],
    [1000, 0],
  ])
  const spur = line('Spur', [
    [500, 0],
    [500, 600],
  ])
  const bridge = line('Bridge', [
    [800, -300],
    [800, 300],
  ])
  const network = buildSnapNetwork([main, spur, bridge])

  it('snaps a click to the nearest line within the tolerance, preferring a vertex near it', () => {
    const hit = snapToNetwork(network, at(250, 8), 20)!
    expect(hit.name).toBe('Main FSR')
    expect(hit.metres).toBeCloseTo(8, 1)
    expect(hit.vertex).toBe(false)
    const corner = snapToNetwork(network, at(505, 6), 20)!
    expect(corner.vertex).toBe(true)
    expect(frame.toXY(corner.point)[0]).toBeCloseTo(500, 3)
    expect(snapToNetwork(network, at(250, 40), 20)).toBeNull()
  })

  it('routes along shared vertices', () => {
    const from = snapToNetwork(network, at(100, 0), 5)!
    const to = snapToNetwork(network, at(500, 400), 5)!
    const route = routeBetween(network, from, to)!
    expect(route.metres).toBeCloseTo(400 + 400, 0)
    expect(route.names).toEqual(['Main FSR', 'Spur'])
    expect(lineMetres(route.path)).toBeCloseTo(800, 0)
  })

  it('never turns at a crossing that is only in the drawing', () => {
    const from = snapToNetwork(network, at(100, 0), 5)!
    const to = snapToNetwork(network, at(800, 200), 5)!
    expect(routeBetween(network, from, to)).toBeNull()
    const leg = planLeg(network, at(100, 0), at(800, 200), 5)
    expect(leg.onNetwork).toBe(false)
    expect(leg.label).toBe(STRAIGHT_LEG_LABEL)
    expect(leg.path).toHaveLength(2)
  })

  it('routes both ways along one stretch, and only forward on a one-way line', () => {
    const one = buildSnapNetwork([
      line(
        'One way',
        [
          [0, 0],
          [1000, 0],
        ],
        1,
      ),
    ])
    const a = snapToNetwork(one, at(200, 0), 5)!
    const b = snapToNetwork(one, at(700, 0), 5)!
    expect(routeBetween(one, a, b)?.metres).toBeCloseTo(500, 0)
    expect(routeBetween(one, b, a)).toBeNull()
    const both = buildSnapNetwork([main])
    const c = snapToNetwork(both, at(700, 0), 5)!
    const d = snapToNetwork(both, at(200, 0), 5)!
    expect(routeBetween(both, c, d)?.metres).toBeCloseTo(500, 0)
  })

  it('joins a line whose end lies on another within the join tolerance', () => {
    const tee = buildSnapNetwork([
      line('Through', [
        [0, 0],
        [1000, 0],
      ]),
      line('Branch', [
        [400, 3],
        [400, 500],
      ]),
    ])
    const route = routeBetween(tee, snapToNetwork(tee, at(0, 0), 5)!, snapToNetwork(tee, at(400, 500), 5)!)
    expect(route?.metres).toBeCloseTo(900, 0)
  })

  it('makes a straight leg without a network, and labels coverage', () => {
    expect(planLeg(null, at(0, 0), at(100, 0), 10).onNetwork).toBe(false)
    const leg = planLeg(network, at(0, 2), at(500, 300), 10)
    expect(leg.onNetwork).toBe(true)
    expect(leg.label).toBe('Main FSR, Spur')
    const coverage = networkCoverage(network, [...leg.path, at(900, 500)])
    expect(coverage.segments.at(-1)!.onNetwork).toBe(false)
    expect(coverage.onMetres).toBeCloseTo(800, 0)
    expect(coverage.offMetres).toBeGreaterThan(400)
  })
})
