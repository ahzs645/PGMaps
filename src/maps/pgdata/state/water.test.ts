import { describe, expect, it } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import {
  waterHazardRatingsAtom,
  waterSelectedBoundaryAtom,
  waterSelectedFacilityAtom,
  waterShowReportAtom,
} from './water'

describe('the water tab’s choices', () => {
  it('clears the selected boundary when a facility is selected, and closes the report when it is cleared', () => {
    const registry = testRegistry()
    registry.set(waterSelectedBoundaryAtom, 'chsa-1')
    registry.set(waterShowReportAtom, true)
    registry.set(waterSelectedFacilityAtom, 'facility-7')
    expect(registry.get(waterSelectedFacilityAtom)).toBe('facility-7')
    expect(registry.get(waterSelectedBoundaryAtom)).toBeNull()
    expect(registry.get(waterShowReportAtom)).toBe(true)
    registry.set(waterSelectedFacilityAtom, null)
    expect(registry.get(waterSelectedFacilityAtom)).toBeNull()
    expect(registry.get(waterShowReportAtom)).toBe(false)
  })

  it('keeps a choice while nothing reads it, as the page’s state did while another tab was open', async () => {
    const registry = testRegistry()
    const release = registry.mount(waterHazardRatingsAtom)
    registry.set(waterHazardRatingsAtom, ['High'])
    release()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(registry.get(waterHazardRatingsAtom)).toEqual(['High'])
  })
})
