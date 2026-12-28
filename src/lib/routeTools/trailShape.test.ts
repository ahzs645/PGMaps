import { describe, expect, it } from 'vitest'
import { trailShape } from './trailShape'
import { outAndBack } from './edit'
import type { LngLat } from './geometry'

describe('trail types from the recorded path', () => {
  const a: LngLat = [-122, 54]
  const b: LngLat = [-122, 54.01]
  const c: LngLat = [-122.01, 54.01]
  it('does not close point-to-point walks or mistake a loop for a return leg', () => {
    expect(trailShape([a, b, c])).toBe('Point to point')
    expect(trailShape([a, b, c, a])).toBe('Loop')
    expect(trailShape([a, a])).toBeNull()
    expect(trailShape([])).toBeNull()
  })
  it('recognises a retraced line with uneven samples and GPS drift', () => {
    expect(trailShape(outAndBack([a, b, c]))).toBe('Out and back')
    expect(trailShape([a, b, c, [-122.005, 54.01003], [-122.00003, 54.01], [-122.00002, 54.00003]])).toBe(
      'Out and back',
    )
  })
})
