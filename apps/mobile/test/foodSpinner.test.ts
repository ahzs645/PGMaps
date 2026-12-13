import { describe, it, expect } from 'vitest'
import { sampleWheel, wheelChoices, wheelSound } from '@/lib/mapApps/wheel'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'
import { point, type Place } from '@/lib/mapApps/places'
import { DINING_CATEGORIES } from '@/maps/foodmap/dining'
import { diningFacts, violationsSince } from '@/maps/foodmap/roulette'
import type { Restaurant } from '@/maps/foodmap/types'
import { foodChoices, type FoodFilters } from '../src/features/explore/food-safety/foodChoices'

const sample: Restaurant = {
  name: 'Bistro',
  address: 'Main Street',
  establishment_type: 'Restaurant',
  facility_type: 'Restaurant',
  latitude: 54,
  longitude: -123,
  details_url: 'sample',
  hazard_rating: 'High',
  current_hazard_rating: 'Moderate',
  inspections: [
    {
      date: '5-Jan-2025',
      hazard_rating: 'Low',
      critical_violations_count: 0,
      non_critical_violations_count: 1,
      violations: [{ code: 'test', description: 'test', observation: 'test' }],
    },
    {
      inspection_date: 'March 18, 2024',
      hazard_rating: 'Low',
      critical_violations_count: 0,
      non_critical_violations_count: 0,
    },
  ],
}
const record: Place = {
  title: sample.name,
  geometry: point(-123, 54),
  layer: 'Food',
  detail: ['Main Street', 'Restaurant', 'Hazard rating · Moderate'],
  dining: diningFacts(sample),
}
const defaults: FoodFilters = { categories: DINING_CATEGORIES, excluded: [], limit: -1, months: 0, radius: 0 }

describe('shared food wheel', () => {
  it('defaults to subtle audio and remembers a muted wheel after restarting', () => {
    const quiet = wheelSound(undefined)
    const normal = wheelSound('standard')
    expect(quiet.value).toBe('subtle')
    expect(quiet.tick).toBeGreaterThan(0)
    expect(quiet.tick).toBeLessThan(normal.tick)
    expect(quiet.winner).toBeLessThan(normal.winner)
    const state = parseAppState(serializeAppState({ ...EMPTY_STATE, wheelSound: 'off' }))
    expect(wheelSound(state.wheelSound)).toMatchObject({ value: 'off', tick: 0, winner: 0 })
    expect(wheelSound('bad setting')).toBe(quiet)
  })

  it('keeps the same category, rating and inspection data after saving the area', () => {
    const saved: Place = JSON.parse(JSON.stringify(record))
    expect(foodChoices([saved], defaults)).toMatchObject([{ category: 'Restaurant', rating: 'Moderate', count: 1 }])
    const checks = saved.dining!.inspections
    expect(checks[1].at).toBe(new Date(2024, 2, 18).getTime())
    expect(violationsSince(checks, 6, new Date(2025, 2, 1))).toBe(1)
    expect(violationsSince(checks, 3, new Date(2025, 8, 1))).toBe(0)
    expect(foodChoices([saved], { ...defaults, limit: 0 })).toHaveLength(0)
    expect(foodChoices([saved], { ...defaults, excluded: ['Moderate'] })).toHaveLength(0)
  })
  it('keeps map search results scoped and excludes non-dining premises, distant sites and other layers', () => {
    const records = [
      record,
      { ...record, layer: 'Transit' },
      { ...record, geometry: point(-122, 54) },
      { ...record, dining: { ...record.dining!, category: null } },
    ]
    expect(
      foodChoices(records, { ...defaults, radius: 1, origin: { lng: -123, lat: 54 } }).map((c) => c.place),
    ).toEqual([record])
    expect(foodChoices(records, { ...defaults, categories: [] })).toEqual([])
    expect(foodChoices([{ ...record, dining: undefined }], defaults)).toHaveLength(1)
    expect(foodChoices([{ ...record, dining: undefined, title: 'Costco Food Court' }], defaults)).toHaveLength(0)
  })
  it('preserves the exact branch when the canvas returns a name and never draws placeholder entries', () => {
    const items = ['Shop', 'Shop', 'Shop (2)', 'Shop']
    const entries = wheelChoices(items)
    expect(new Set(entries.map((e) => e.name)).size).toBe(items.length)
    expect(entries.find((e) => e.name === 'Shop (2)')?.id).toBe('1')
    expect(sampleWheel([], 4)).toEqual([])
    expect(sampleWheel(entries, 2, () => 0)).toHaveLength(2)
    expect(sampleWheel(entries, 0, () => 0)).toHaveLength(4)
    expect(entries[0].id).toBe('0')
  })
})
