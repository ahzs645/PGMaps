import { createExpression, latest } from '@maplibre/maplibre-gl-style-spec'
import { expect, it } from 'vitest'
import { DEFAULT_WATER_AREAS, linkedWaterAreas, misplacedFacility, waterAreaFill } from './areas'
import { WATER_BOUNDARY_CONFIG } from './constants'
import type { WaterBoundaryLevel } from './types'

const color = (max: number, metricValue?: number) => {
  const parsed = createExpression(waterAreaFill(max), 'fill-color', latest.paint_fill['fill-color'] as never)
  if (parsed.result !== 'success') throw Error(JSON.stringify(parsed.value))
  return parsed.value.evaluate({ zoom: 5 }, {
    type: 3,
    properties: metricValue === undefined ? {} : { metricValue },
  } as never) as { a: number; toString(): string }
}

it('leaves an area with nothing listed unshaded, and shades every other one', () => {
  for (const max of [0, 1, 180]) {
    expect(color(max, 0).a).toBe(0)
    expect(color(max).a).toBe(0)
  }
  expect(color(1, 1).a).toBe(1)
  expect(color(180, 1).a).toBe(1)
  expect(color(180, 180).toString()).not.toBe(color(180, 1).toString())
})

it('opens on the points alone', () => {
  expect(DEFAULT_WATER_AREAS.shown).toBe(false)
})

it('takes from a link only boundaries the site has', () => {
  for (const level of Object.keys(WATER_BOUNDARY_CONFIG) as WaterBoundaryLevel[])
    expect(linkedWaterAreas(level)?.level).toBe(level)
  expect(linkedWaterAreas('lha')).toEqual({ level: 'lha', source: 'bcHealth' })
  expect(linkedWaterAreas('municipality')).toBeUndefined()
  expect(linkedWaterAreas('constructor')).toBeUndefined()
  expect(linkedWaterAreas(undefined)).toBeUndefined()
})

it('counts no facility the geocoder put far from its own town', () => {
  expect(misplacedFacility({ google_expected_city_distance_km: 717.4 })).toBe(true)
  expect(misplacedFacility({ google_expected_city_distance_km: 74.7 })).toBe(false)
  expect(misplacedFacility({})).toBe(false)
})
