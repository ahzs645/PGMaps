import { expect, it } from 'vitest'
import type { SourceGrid } from '@/lib/lidar/sourceGrids'
import { groundReading } from './ground'

// PROJ EPSG:1946 places this WGS84 point at 512322.84 E, 5971743.79 N.
const point = [-122.8125, 53.894] as const
const grid: SourceGrid = {
  bounds: [512321, 5971743, 512323, 5971745],
  width: 2,
  height: 2,
  resolution: 1,
  values: new Float32Array([1, 2, 0, 3]),
  noData: 0,
}

it('reads the projected source cell even for a gap too small to show in the preview', () => {
  expect(groundReading(grid, 'confidence', ...point)).toBe('Missing ground · 1 m source cell')
  expect(groundReading(grid, 'confidence', -123, 53)).toBe('Outside the observed footprint')
  const outside = { ...grid, values: new Float32Array(4) }
  expect(groundReading(outside, 'confidence', ...point)).toBe('Outside the observed footprint')
  const measured = { ...outside, noData: -9999 }
  expect(groundReading(measured, 'support', ...point)).toBe('0.0 m to nearest ground cell · 1 m source grid')
  const distance = { ...measured, values: new Float32Array([0, 1, -9999, 35.25]) }
  expect(groundReading(distance, 'support', ...point)).toBe('35.3 m to nearest ground cell · 1 m source grid')
  expect(groundReading({ ...distance, values: new Float32Array(4).fill(-9999) }, 'support', ...point)).toBe(
    'Outside the observed footprint',
  )
})
