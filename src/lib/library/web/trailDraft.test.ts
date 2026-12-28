import { describe, expect, it } from 'vitest'
import type { LngLat } from '@/lib/routeTools/geometry'
import { MAX_VERTICES } from '../model'
import { isViewpoint } from '../trailItems'
import { draftLength, draftTrail } from './trailDraft'

describe('Trails on the Library map', () => {
  const a: LngLat = [-122.8, 53.88]
  const b: LngLat = [-122.79, 53.88]
  const c: LngLat = [-122.79, 53.89]

  it('closes only an explicit loop and never adds two closing points', () => {
    const line = [a, b, c]
    expect(draftTrail('Path', line, 'Path')?.geometry?.coordinates).toEqual([a, b, c])
    const loop = draftTrail('Loop', line, 'Loop')
    expect(loop?.geometry).toEqual({ type: 'LineString', coordinates: [a, b, c, a] })
    expect(draftTrail('Loop', [...line, a], 'Loop')).toEqual(loop)
    expect(line).toEqual([a, b, c])
  })

  it('shows the full return distance and retraces the outbound points', () => {
    const outbound = draftTrail('Path', [a, b, c], 'Creek')
    const both = draftTrail('Out and back', [a, b, c], 'Creek')
    expect(both?.geometry?.coordinates).toEqual([a, b, c, b, a])
    expect(draftLength(both)).toBeCloseTo(2 * draftLength(outbound)!)
  })

  it('requires enough distinct points and refuses a return beyond the library limit', () => {
    expect(draftTrail('Loop', [a, b, a], 'Loop')).toBeNull()
    expect(draftTrail('Path', [a], 'Path')).toBeNull()
    const long = Array.from({ length: Math.floor(MAX_VERTICES / 2) + 1 }, (_, i): LngLat => [-122, 53 + i / 10000])
    expect(draftTrail('Out and back', long, 'Long')).toBeNull()
  })

  it('produces a single tagged viewpoint', () => {
    const point = draftTrail('Viewpoint', [b], 'Lookout')
    expect(point && isViewpoint(point)).toBe(true)
    expect(point?.geometry).toEqual({ type: 'Point', coordinates: b })
    expect(draftTrail('Viewpoint', [b, c], 'Two')).toBeNull()
  })
})
