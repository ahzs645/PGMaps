import { describe, expect, it } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { cityTreeSize, cityTreeStems, trunkCm } from './trees'

const tree = (lng: number, lat: number, properties: GeoJSON.GeoJsonProperties = {}) => ({
  type: 'Feature' as const,
  geometry: { type: 'Point' as const, coordinates: [lng, lat] },
  properties,
})

describe('City trees in the 3D map', () => {
  it('keeps a recorded height and otherwise grows one from the trunk, never past the kind’s own height', () => {
    expect(cityTreeSize({ CommonName: 'Green Ash', TreeHeight_m: 3, DBH: 40 })).toMatchObject({
      heightM: 3,
      estimated: false,
    })
    const heights = [2, 10, 40, 222].map((DBH) => cityTreeSize({ CommonName: 'Green Ash', DBH }).heightM)
    expect(heights).toEqual([...heights].sort((a, b) => a - b))
    expect(heights[0]).toBeGreaterThan(1.3)
    expect(heights[3]).toBeLessThanOrEqual(18)
    expect(cityTreeSize({ CommonName: 'Flowering Crabapple', DBH: 222 }).heightM).toBeLessThanOrEqual(8)
    expect(cityTreeSize({ CommonName: 'Green Ash', DBH: 40 }).estimated).toBe(true)
  })

  it('reads the metres that new trees are entered in, and a zero as not measured', () => {
    expect(trunkCm(0.035)).toBeCloseTo(3.5)
    expect(trunkCm(17.4)).toBe(17.4)
    for (const none of [0, null, undefined, -4, NaN, '12']) expect(trunkCm(none)).toBeNull()
    expect(cityTreeSize({ DBH: 0 })).toEqual(cityTreeSize({}))
  })

  it.each([
    ['White Spruce', 'spruce'],
    ['Douglas Fir', 'douglasFir'],
    ['Subalpine Fir', 'fir'],
    ['Siberian Larch', 'westernLarch'],
    ['Paper Birch', 'birch'],
    ['Swedish Columnar Aspen', 'aspen'],
    ['Black Cottonwood', 'cottonwood'],
    ['Burr Oak', 'garryOak'],
    ['American Elm', 'bigleafMaple'],
    [null, 'bigleafMaple'],
  ])('draws %s as the nearest drawing, %s', (CommonName, species) => {
    expect(cityTreeSize({ CommonName }).species).toBe(species)
  })

  it('leaves out trees inside a shown footprint and draws the rest the same each time', () => {
    const trees = {
      type: 'FeatureCollection' as const,
      features: [tree(-122.75, 53.91), tree(-122.749, 53.91, { CommonName: 'White Spruce', DBH: 8 })],
    }
    const building = { geometry: siteRectangle([-122.75, 53.91], 12, 6) }
    expect(cityTreeStems(trees, [])).toHaveLength(2)
    const stems = cityTreeStems(trees, [building])
    expect(stems).toHaveLength(1)
    expect(stems[0]).toMatchObject({ lng: -122.749, species: 'spruce', form: 'young', elevationMeters: 0 })
    expect(stems[0].variant).toBeLessThan(4)
    expect(cityTreeStems(trees, [building])).toEqual(stems)
  })
})
