import { expect, it, vi } from 'vitest'
import type { Place } from '@/lib/mapApps/places'
import { categoryRings, MAX_RING_COLOURS } from '../src/maps/categoryRings'
import { categoryRingName, ringsInView } from '../src/maps/ClusterImages'
import { linkedExplorerLayers } from '../src/maps/mapExtras'

vi.mock('@maplibre/maplibre-react-native', () => ({ Images: () => null }))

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

it('names a ring by its colours, so two maps that split alike keep their own', () => {
  const name = (palette: string[]) => JSON.stringify(categoryRingName(palette))
  expect(name(['#22c55e', '#f59e0b'])).not.toBe(name(['#0f766e', '#c2410c']))
})

it('works out the pictures in view as the ring layer names them', () => {
  const palette = ['#22c55e', '#f59e0b']
  const cluster = { ...point(0), properties: { point_count: 9, category0: 7, category1: 2 } }
  expect(ringsInView('category', palette, [cluster, cluster, point(1)])).toEqual(['category-22c55ef59e0b:9:3:'])
})
