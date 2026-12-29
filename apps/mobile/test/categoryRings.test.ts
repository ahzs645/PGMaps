import { expect, it } from 'vitest'
import type { Place } from '@/lib/mapApps/places'
import { categoryRings, MAX_RING_COLOURS } from '../src/maps/categoryRings'
import { linkedExplorerLayers } from '../src/maps/mapExtras'

const point = (row: number): GeoJSON.Feature => ({
  type: 'Feature',
  properties: { row },
  geometry: { type: 'Point', coordinates: [0, 0] },
})

it('numbers points by their colour on the map, the commonest first', () => {
  const rows = ['#aa0000', '#00bb00', '#00bb00'].map((color) => ({ color }) as Place)
  const features = rows.map((_, i) => point(i))
  expect(categoryRings(features, rows)).toEqual(['#00bb00', '#aa0000'])
  expect(features.map((f) => f.properties?.category)).toEqual([1, 0, 0])
  // A chosen colouring wins over the place's own.
  expect(
    categoryRings(
      features,
      rows,
      rows.map(() => ({ color: '#123456' })),
    ),
  ).toEqual(['#123456'])
})

it('shares the last wedge among the colours past the limit', () => {
  const rows = Array.from({ length: MAX_RING_COLOURS + 4 }, (_, i) => ({ color: '#0000' + (10 + i) }) as Place)
  const features = rows.map((_, i) => point(i))
  const palette = categoryRings(features, rows)
  expect(palette).toHaveLength(MAX_RING_COLOURS)
  expect(Math.max(...features.map((f) => f.properties?.category))).toBe(MAX_RING_COLOURS - 1)
})

it('opens an Explorer link on its own layers', () => {
  expect(linkedExplorerLayers()).toEqual({ hidden: [], extra: [] })
  const none = linkedExplorerLayers([])
  expect(none.extra).toEqual([])
  expect(none.hidden.length).toBeGreaterThan(0)
  const all = linkedExplorerLayers(['all'])
  expect(all.hidden).toEqual([])
  expect(all.extra.length).toBeGreaterThan(0)
})
