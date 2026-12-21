import { describe, expect, it } from 'vitest'
import { facilityInfo } from '@/lib/mapApps/facility'
import { googleDirections } from '../src/components/native/directions.types'
import type { Place } from '@/lib/mapApps/places'

const place: Place = {
  title: 'Test',
  layer: 'Food',
  detail: ['Main Street', 'Restaurant', 'Hazard rating · Low', 'Saved report'],
}
describe('facility presentation', () => {
  it('separates the category and hides duplicate dated summaries', () => {
    const record = {
      ...place,
      facts: { inspections: [{ date: '2026-01-02', rating: 'Low', critical: 0, other: null, findings: [] }] },
    }
    expect(facilityInfo(record, 1.9)).toMatchObject({
      location: 'Main Street · 1.9 km away',
      rating: 'Low',
      category: 'Restaurant',
      legacy: [],
    })
    expect(facilityInfo(record).location).toBe('Main Street')
  })
  it('uses structured fields even when a facility has no street address', () => {
    const facts = { facility: { address: '', category: 'Grocery store' } }
    expect(facilityInfo({ ...place, facts }, 1)).toMatchObject({
      location: '1 km away',
      category: 'Grocery store',
      legacy: [],
    })
  })
  it('retains old offline summaries and handles a missing category or address', () => {
    expect(facilityInfo(place).legacy).toEqual(['Saved report'])
    expect(facilityInfo({ ...place, detail: ['Main Street', 'Hazard rating · Moderate'] }, 0.23).location).toBe(
      'Main Street · 230 m away',
    )
    expect(facilityInfo({ ...place, detail: ['Restaurant', 'Hazard rating · Low'] }).location).toBe('')
  })
  it('uses latitude then longitude without sending the user position to the maps provider', () => {
    expect(googleDirections({ name: 'Test', lat: 54, lng: -123 })).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=54,-123',
    )
  })
})
