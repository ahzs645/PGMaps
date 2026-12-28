import { expect, it } from 'vitest'
import { WATER_AREA_NOTES } from '@/maps/pgdata/water/areas'
import { featureDetails } from '@/lib/mapApps/featureDetails'
import type { Place } from '@/lib/mapApps/places'
import { waterAreaLink } from '../src/maps/useWater'
import { waterOverlay, waterRegions } from '../src/maps/waterAreas'

const box = (title: string, x: number): Place => ({
  title,
  layer: 'Areas',
  detail: [title + '-code'],
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [x, 0],
        [x + 1, 0],
        [x + 1, 1],
        [x, 1],
        [x, 0],
      ],
    ],
  },
})
const system = (x: number, more: Partial<NonNullable<NonNullable<Place['facts']>['water']>> = {}): Place => ({
  title: 'System',
  layer: 'Water systems',
  detail: [],
  geometry: { type: 'Point', coordinates: [x, 0.5] },
  facts: { water: { id: 'a', name: 'System', city: '', unique: true, ...more } },
})
const regions = waterRegions([box('North', 0), box('South', 5)])
const values = (overlay: ReturnType<typeof waterOverlay>) => overlay.data.features.map((f) => f.properties?.metricValue)

it('counts the facilities in each area, and leaves out one mapped far from its town', () => {
  const overlay = waterOverlay(
    regions,
    'chsa',
    [system(0.5), system(0.6), system(9), system(5.5, { misplaced: true })],
    'facilities',
  )
  expect(values(overlay)).toEqual([2, 0])
  expect(overlay.max).toBe(2)
  expect(overlay.areas[0].detail).toEqual(['Facilities · 2', 'Boundary · North-code'])
  // Nothing listed is said as that, never as a count of zero.
  expect(overlay.areas[1].detail).toEqual([
    'Facilities · None listed',
    WATER_AREA_NOTES.facilities,
    'Boundary · South-code',
  ])
  expect(overlay.note).toContain('up to 2 per area')
  // An area is not a water system, so its sheet does not speak of one.
  expect(featureDetails('water', overlay.areas[0])).toMatchObject({ section: 'Area', note: undefined })
  expect(featureDetails('water', system(0.5)).section).not.toBe('Area')
})

it('counts every notice on show in the notices view, not the places they are at', () => {
  const overlay = waterOverlay(
    regions,
    'chsa',
    [system(0.5, { kinds: ['boilWater', 'boilWater'] }), system(5.5, { kinds: ['boilWater'] })],
    'notices',
  )
  expect(values(overlay)).toEqual([2, 1])
  expect(overlay.areas[0].detail.slice(0, 2)).toEqual(['Active notices · 2', 'Places with a notice · 1'])
  expect(waterOverlay(regions, 'chsa', [], 'notices').note).toBe(WATER_AREA_NOTES.notices)
})

it('names the shaded areas in the web link', () => {
  expect(waterAreaLink('https://example.org/misc?tab=water&waterView=notices', 'lha')).toBe(
    'https://example.org/misc?tab=water&waterView=notices&waterAreas=lha',
  )
})
