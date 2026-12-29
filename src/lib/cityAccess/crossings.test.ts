import { describe, expect, it } from 'vitest'
import { addCrossings, gapWait, signalWait } from './crossings'
import type { Arc } from './network'

describe('waits', () => {
  it('grow with the traffic and are nothing without it', () => {
    expect(gapWait({ vehiclesAnHour: 0, metres: 14 })).toBe(0)
    expect(gapWait({ vehiclesAnHour: 400, metres: 11 })).toBeCloseTo(13.6, 1)
    expect(gapWait({ vehiclesAnHour: 1000, metres: 14 })).toBeGreaterThan(100)
  })
  it('at a signal are the usual formula', () => {
    expect(signalWait(90, 20)).toBeCloseTo(27.2, 1)
  })
})

describe('addCrossings', () => {
  // A side street 0-1-2 crosses a busy one 3-1-4 at node 1.
  const arcs: Arc[] = [
    [0, 1, 10],
    [1, 2, 10],
    [3, 1, 10],
    [1, 4, 10],
  ]
  const costs = addCrossings(5, arcs, [0, 0, 3, 3], (node, rank) => (node === 1 && rank === 3 ? 40 : NaN)).map(
    ([, , cost]) => cost,
  )
  it('charges a whole wait to go across, half to join and none to pass', () => {
    expect(costs[0] + costs[1]).toBe(60)
    expect(costs[0] + costs[3]).toBe(40)
    expect(costs[2] + costs[3]).toBe(20)
  })
})
