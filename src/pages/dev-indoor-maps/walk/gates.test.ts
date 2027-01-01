import { describe, expect, it } from 'vitest'
import type { FoldingGate } from '@/lib/foldingGate/foldingGate'
import { footing, type Place } from './footing'
import { byGate, gateShows, withGates } from './gates'

/** A gate of 4 m that runs east, with its pocket after it, on a floor of 20 m. */
const gate: FoldingGate = {
  track: [
    [-2, 0],
    [3.5, 0],
  ],
  shut: [0, 4],
  folded: [4.2, 5.4],
  foot: 1,
  height: 3,
  panels: 20,
}
const floor = {
  positions: new Float32Array([-10, 1, -10, 10, 1, -10, 10, 1, 10, -10, 1, 10]),
  indices: new Uint32Array([0, 2, 1, 0, 3, 2]),
}
const from: Place = [0, 1, 2]
const walker = (open: number) => withGates(footing([floor]), [gate], () => open)

describe('a folding gate in the way', () => {
  it('stops who walks at it while it is shut, from either side and in one long step', () => {
    expect(walker(0).walk(from, 0, -1.9)[2]).toBeGreaterThan(0.3)
    expect(walker(0).walk([0, 1, -2], 0, 5)[2]).toBeLessThan(-0.3)
  })
  it('lets them by once it is open enough', () => {
    for (const open of [0.5, 1]) expect(walker(open).walk(from, 0, -4)[2]).toBeCloseTo(-2, 5)
  })
  it('has them slide along it, and go round its end', () => {
    const [x, , z] = walker(0).walk([0, 1, 0.5], 1, -1)
    expect(x).toBeCloseTo(1, 1)
    expect(z).toBeGreaterThan(0.3)
    expect(walker(0).walk([-4, 1, 2], 0, -4)[2]).toBeCloseTo(-2, 5)
  })
  it('lets out who stood in it when it shut', () => {
    expect(walker(0).walk([0, 1, 0.1], 0, 1)[2]).toBeCloseTo(1.1, 5)
  })
  it('is no matter to a storey over it', () => {
    const over = { ...floor, positions: floor.positions.map((v, k) => (k % 3 === 1 ? 5.4 : v)) }
    expect(withGates(footing([over]), [gate], () => 0).walk([0, 5.4, 2], 0, -4)[2]).toBeCloseTo(-2, 5)
  })
  it('is within reach beside it only', () => {
    expect([byGate([gate], from), byGate([gate], [0, 1, 5]), byGate([gate], [0, 5.4, 1])]).toEqual([true, false, false])
  })
  it('takes no click once it is folded away', () => {
    expect([gateShows('gate', 0), gateShows('gate-glass', 1), gateShows('walls', 1)]).toEqual([true, false, true])
  })
})
