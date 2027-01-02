import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import type { InventoryData } from '../../inventory/types'
import { NAZKO, type Cloud } from '../cloud'
import { catalogPlots, FILE_PLOTS } from './catalogData'
import { canopyGrid, footprints, intersects, plotPlaces, stands, treeTops, unionBounds } from './plotPlaces'

const inventory: InventoryData = JSON.parse(
  readFileSync(new URL('../../inventory/inventory.generated.json', import.meta.url), 'utf8'),
)
const cores = inventory.support.features.map((f) => String(f.properties!.id))
const none = { id: 'local', crs: 0, models: [], ids: new Uint32Array() } as unknown as Cloud
const places = plotPlaces(catalogPlots([...cores, ...FILE_PLOTS], none, inventory))

it('draws each core on its inventory footprint', () => {
  expect(places).toHaveLength(10)
  for (const feature of inventory.support.features) {
    const ring = places.find((p) => p.id === feature.properties!.id)!.footprint.coordinates[0]
    const source = feature.geometry.coordinates[0].slice(0, 4)
    for (const [lon, lat] of ring)
      // About 2 cm, the rounding of the published corners.
      expect(Math.min(...source.map(([x, y]) => Math.hypot(x - lon, y - lat)))).toBeLessThan(3e-7)
  }
  expect(footprints(places).features.map((f) => f.properties.id)).toEqual(places.map((p) => p.id))
})

it('places the file surveys from published corners and covers British Columbia', () => {
  const [w, s, e, n] = unionBounds(places)!
  expect([w, s, e, n].map(Math.round)).toEqual([-124, 51, -118, 54])
  expect(places.find((p) => p.id === NAZKO)!.bounds[0]).toBe(w)
  expect(unionBounds([])).toBeNull()
  const flights = stands(places).find((stand) => stand.id === 'Revelstoke')!
  expect(flights.places.map((p) => p.short)).toEqual(['2024', '2025'])
  expect(stands(places)).toHaveLength(9)
})

it('leaves a core without its inventory record unplaced', () => {
  expect(plotPlaces(catalogPlots(cores, none, null))).toEqual([])
})

it('counts partial intersections', () => {
  expect(intersects([0, 0, 2, 2], [1, 1, 3, 3])).toBe(true)
  expect(intersects([0, 0, 2, 2], [2.1, 0, 3, 3])).toBe(false)
})

it('reprojects the canopy squares, leaves out unsupported ones and keeps only SAT tops', () => {
  const grid = canopyGrid([
    { x: 511498, y: 5972365, value: 0 },
    { x: 511548, y: 5972365, value: null },
  ])
  expect(grid.features.map((f) => f.properties)).toEqual([{ id: 0, canopy: 0 }])
  expect(grid.features[0].geometry.coordinates[0][0][0]).toBeCloseTo(-122.82, 1)
  expect(treeTops(inventory).features).toHaveLength(763)
})
