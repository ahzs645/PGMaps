import { describe, expect, it } from 'vitest'
import proj4 from 'proj4'
import { BC_ALBERS, projectedCrsDefinition } from '@/lib/geo/projectedCrs'
import { geographicTiles, tileLayout } from './tileMapData'

const tiles = Array.from({ length: 25 }, (_, i) => ({
  tile_id: i + 1,
  tile_xmin: 1_200_000.25 + (i % 5) * 20,
  tile_ymin: 1_000_000.75 + Math.floor(i / 5) * 20,
}))

describe('Native and geographic structural tiles', () => {
  it.each([
    [402049.552375, 5693542.12155],
    [402049.552449, 5693542.121585],
  ])('preserves the 4 × 4 UTM grid offset at %f E and %f N', (west, south) => {
    const grid = Array.from({ length: 16 }, (_, i) => ({
      tile_id: i + 1,
      tile_xmin: west + (i % 4) * 20,
      tile_ymin: south + Math.floor(i / 4) * 20,
    }))
    const shuffled = [...grid].reverse()
    const layout = tileLayout(shuffled)
    expect(layout.map((cell) => cell.id)).toEqual([13, 14, 15, 16, 9, 10, 11, 12, 5, 6, 7, 8, 1, 2, 3, 4])
    const { centres, collection, bounds } = geographicTiles(shuffled, 26911)
    expect(collection.features).toHaveLength(16)
    expect(bounds![0]).toBeCloseTo(-118.4076, 4)
    expect(bounds![1]).toBeCloseTo(51.3847, 4)
    const utm = projectedCrsDefinition(26911)!
    for (const { id, index, column, row } of layout) {
      const westTile = west + column * 20
      const southTile = south + (3 - row) * 20
      const feature = collection.features[index]
      expect(feature.id).toBe(id)
      const ring = feature.geometry.coordinates[0]
      expect(ring[4]).toEqual(ring[0])
      for (const [i, coordinate] of [ring[0], centres[index], ring[2]].entries()) {
        const [x, y] = proj4('EPSG:4326', utm, coordinate)
        expect(x).toBeCloseTo(westTile + 10 * i, 5)
        expect(y).toBeCloseTo(southTile + 10 * i, 5)
      }
    }
  })
  it('orients north at the top and preserves the source index for colours in disordered inputs', () => {
    const shuffled = [...tiles.slice(8), ...tiles.slice(0, 8)]
    const cells = tileLayout(shuffled)
    expect(cells.slice(0, 5).map((c) => c.id)).toEqual([21, 22, 23, 24, 25])
    expect(cells[20]).toMatchObject({ id: 1, row: 4, column: 0 })
    for (const cell of cells) expect(shuffled[cell.index].tile_id).toBe(cell.id)
  })

  it('places the BC Albers origin at the central meridian in GeoJSON longitude, latitude order', () => {
    const { collection } = geographicTiles([{ tile_id: 1, tile_xmin: 1_000_000, tile_ymin: 0 }])
    const [sw, se, ne, nw, end] = collection.features[0].geometry.coordinates[0]
    expect(sw[0]).toBeCloseTo(-126, 7)
    expect(sw[1]).toBeCloseTo(45, 7)
    expect(se[0]).toBeGreaterThan(sw[0])
    expect(ne[1]).toBeGreaterThan(se[1])
    expect(nw[0]).toBeCloseTo(sw[0], 7)
    expect(sw).toEqual(end)
  })

  it('projects the full 20 m squares and true centres, including fractional offsets and shared boundaries', () => {
    const { collection, bounds, centres } = geographicTiles(tiles)
    expect(collection.features).toHaveLength(25)
    expect(bounds).not.toBeNull()
    const [west, south, east, north] = bounds!
    for (const [i, f] of collection.features.entries()) {
      const { tile_id, tile_xmin, tile_ymin } = tiles[i]
      expect(f.properties.id).toBe(tile_id)
      const ring = f.geometry.coordinates[0]
      for (const [j, coordinate] of [...ring, centres[i]].entries()) {
        expect(coordinate[0]).toBeGreaterThanOrEqual(west)
        expect(coordinate[0]).toBeLessThanOrEqual(east)
        expect(coordinate[1]).toBeGreaterThanOrEqual(south)
        expect(coordinate[1]).toBeLessThanOrEqual(north)
        const [x, y] = proj4('EPSG:4326', BC_ALBERS, coordinate)
        expect(x - tile_xmin).toBeCloseTo([0, 20, 20, 0, 0, 10][j], 4)
        expect(y - tile_ymin).toBeCloseTo([0, 0, 20, 20, 0, 10][j], 4)
      }
      if (i % 5 !== 4) expect(ring[1]).toEqual(collection.features[i + 1].geometry.coordinates[0][0])
      if (i < 20) expect(ring[3]).toEqual(collection.features[i + 5].geometry.coordinates[0][0])
    }
  })
})
