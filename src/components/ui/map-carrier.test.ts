import { describe, expect, it } from 'vitest'
import { keepsView, markCarried, shows } from './map-carrier'

const view = (west: number, south: number, east: number, north: number) => ({
  getBounds: () =>
    ({ getWest: () => west, getSouth: () => south, getEast: () => east, getNorth: () => north }) as never,
})
const box = (x: number, y: number, size: number): GeoJSON.LineString => ({
  type: 'LineString',
  coordinates: [
    [x, y],
    [x + size, y + size],
  ],
})

describe('keeping the view a map arrived with', () => {
  it('shows a shape that is wholly in view and large enough to work on', () => {
    const map = view(0, 0, 10, 10)
    expect(shows(map, [box(4, 4, 2)])).toBe(true)
    expect(shows(map, [box(9, 9, 2)])).toBe(false)
    expect(shows(map, [box(4, 4, 0.4)])).toBe(false)
    expect(shows(map, [])).toBe(false)
  })
  it('counts several shapes together', () => {
    expect(shows(view(0, 0, 10, 10), [box(1, 1, 0.5), box(8, 8, 0.5)])).toBe(true)
  })
  it('leaves a map of the tool’s own to be framed', () => {
    const map = view(0, 0, 10, 10)
    expect(keepsView(map, [box(4, 4, 2)])).toBe(false)
    markCarried(map)
    expect(keepsView(map, [box(4, 4, 2)])).toBe(true)
  })
})
