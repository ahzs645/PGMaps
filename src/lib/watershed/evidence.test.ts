import { expect, it } from 'vitest'
import { crossingProximity, REVIEW_DISTANCE_M } from './evidence'
import type { Coordinate } from './surfaceGrid'

function hit(chainage: number, lat = 54) {
  return { chainage, coordinate: [-122, lat] as Coordinate }
}
it('requires proximity along the road as well as in plan, preserving input order', () => {
  expect(
    crossingProximity([hit(100 + REVIEW_DISTANCE_M), hit(150), hit(201, 54.001), hit(198)], [hit(200), hit(100)]),
  ).toEqual([
    { kind: 'nearby', index: 1 },
    { kind: 'terrain-only' },
    { kind: 'terrain-only' },
    { kind: 'nearby', index: 0 },
  ])
  expect(crossingProximity([hit(0)], [])).toEqual([{ kind: 'terrain-only' }])
})
it('keeps each candidate when one or both sources have clustered contacts', () => {
  expect(crossingProximity([hit(130), hit(131), hit(300)], [hit(134), hit(299), hit(302)])).toEqual([
    { kind: 'ambiguous' },
    { kind: 'ambiguous' },
    { kind: 'ambiguous' },
  ])
})
