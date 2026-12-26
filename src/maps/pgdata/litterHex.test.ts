import { expect, it } from 'vitest'
import { buildLitterHexes, hexFillColor, hexSizeForZoom } from './litterHex'

const report = (lng: number, lat: number, litterCount?: number) => ({
  geometry: { coordinates: [lng, lat] },
  properties: { categoryNames: [], litterCount },
})

it('counts reports and items in the hexagon that holds them, and makes no empty hexagon', () => {
  const hexes = buildLitterHexes(
    [report(-122.75, 53.91, 4), report(-122.75001, 53.91001), report(-122.7, 53.95, 2)],
    350,
  )
  expect(hexes.features.map((f) => [f.properties.recordCount, f.properties.litterCount])).toEqual([
    [2, 5],
    [1, 2],
  ])
  for (const [x, y] of [
    [-122.75, 53.91],
    [-122.7, 53.95],
  ]) {
    const inside = hexes.features.filter((f) => {
      const ring = f.geometry.coordinates[0]
      const xs = ring.map(([lng]) => lng)
      const ys = ring.map(([, lat]) => lat)
      return x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys)
    })
    expect(inside.length).toBeGreaterThan(0)
  }
})

it('keeps a hexagon in place when other reports are filtered out, and shrinks it on zooming in', () => {
  const point = report(-122.75, 53.91)
  const [alone] = buildLitterHexes([point], 350).features
  expect(buildLitterHexes([point, report(-122.9, 53.8)], 350).features).toContainEqual(alone)
  expect(hexSizeForZoom(9)).toBeGreaterThan(hexSizeForZoom(12.5))
  expect(hexSizeForZoom(12.5)).toBeGreaterThan(hexSizeForZoom(17))
  // The colour stops must rise even when there is nothing to scale by.
  expect(hexFillColor(buildLitterHexes([], 350)).filter((stop) => typeof stop === 'number')).toEqual([0, 3.5, 10])
})
