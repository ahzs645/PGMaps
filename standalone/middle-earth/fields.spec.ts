import { expect, test } from '@playwright/test'
import { fieldLevels, parcelGrid } from './src/fields'
import type { Atlas, Box } from './src/model'

test('Dorwinion keeps parcel corners and common fences through pans and subdivisions', async ({ request }) => {
  const atlas: Atlas = await (await request.get('/atlas.json')).json()
  const fields = atlas.features.filter((f) => f.kind === 'area').filter((f) => f.type === 'fields')
  expect(fields).toHaveLength(18)
  const vineyard = fields.find((area) => area.id === 'rhov-dorwinion-vines')!
  const xs = vineyard.poly.map(([x]) => x)
  const ys = vineyard.poly.map(([, y]) => y)
  const box: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  const parcels = parcelGrid(vineyard, box, () => true, [])
  const overview = parcels.grid(1, box)
  const detail = parcels.grid(2, [1510, 401, 1541, 420])
  // The reference at 6.5× has a shared corner near the Celduin. The two
  // smaller parcels retain its vertical boundary, without a crossbar.
  const point = overview.corner(16, 1)
  expect(point[0]).toBeCloseTo(1536.064858, 5)
  expect(point[1]).toBeCloseTo(403.934549, 5)
  expect(detail.corner(32, 2)).toEqual(point)
  expect(detail.divided(32, 2, true)).toBe(true)
  expect(detail.divided(32, 3, true)).toBe(true)
  expect(detail.divided(32, 2, false)).toBe(false)
  expect(detail.corner(33, 2)).toEqual(parcels.grid(2, box).corner(33, 2))

  // The shoreline mask excludes an otherwise planted cell.
  const dry = parcelGrid({ ...vineyard, fieldWater: [] }, box, () => true, [])
  expect(dry.grid(3, box).active(81, 48)).toBe(true)
  expect(parcels.grid(3, box).active(81, 48)).toBe(false)
  expect(overview.active(16, 1)).toBe(true)
  const village = parcelGrid(vineyard, box, () => true, [() => true])
  expect(village.grid(1, box).active(16, 1)).toBe(false)
})

test('field density transitions preserve total opacity and reach the finest grid at the zoom limit', () => {
  for (const [i, z] of [6, 12, 24, 48, 96].entries()) {
    expect(fieldLevels(z)).toEqual([{ level: i + 1, alpha: 1 }])
    const mix = fieldLevels(0.99 * z)
    expect(mix.map((layer) => layer.level)).toEqual([i, i + 1])
    expect(mix[0].alpha).toBeCloseTo(0.5)
    expect(mix[0].alpha + mix[1].alpha).toBe(1)
  }
})
