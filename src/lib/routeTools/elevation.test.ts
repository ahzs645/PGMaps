import { describe, expect, it, vi } from 'vitest'
import { ElevationGrid, DEM_TILE_SIZE, type DemTileRange } from '@pgmaps/geo-toolkit/terrain/terrain'
import {
  demRangeFor,
  demTileSampler,
  gridSampler,
  openMeteoSampler,
  sampleLineElevation,
  type FetchLike,
} from './elevation'
import { openMeteoElevations, openMeteoElevationUrl, OPEN_METEO_MAX_POINTS } from './openMeteo'
import type { LngLat } from './geometry'

const LINE: LngLat[] = [
  [-122.75, 53.91],
  [-122.73, 53.92],
]

/** A grid whose every tile holds a height that rises 1 m per texel eastward. */
function rampGrid(range: DemTileRange): ElevationGrid {
  const grid = new ElevationGrid(range)
  for (let x = range.minX; x <= range.maxX; x++)
    for (let y = range.minY; y <= range.maxY; y++) {
      const tile = new Float32Array(DEM_TILE_SIZE * DEM_TILE_SIZE)
      for (let i = 0; i < tile.length; i++) tile[i] = 600 + (x - range.minX) * DEM_TILE_SIZE + (i % DEM_TILE_SIZE)
      grid.setTile(x, y, tile)
    }
  return grid
}

describe('elevation samplers', () => {
  it('reads an elevation grid the caller holds', async () => {
    const range = demRangeFor(LINE, 13)!
    const sampled = await sampleLineElevation(LINE, gridSampler(rampGrid(range)), { spacingMetres: 100 })
    expect(sampled.backend).toBe('grid')
    expect(sampled.elevations.every(Number.isFinite)).toBe(true)
    // Eastward along the line, so the ramp rises.
    expect(sampled.elevations.at(-1)!).toBeGreaterThan(sampled.elevations[0])
    expect(sampled.points).toHaveLength(sampled.distances.length)
  })

  it('gives NaN where the grid has no tile', async () => {
    const range = demRangeFor(LINE, 13)!
    const empty = new ElevationGrid(range)
    const heights = await gridSampler(empty).sample(LINE)
    expect(heights.every(Number.isNaN)).toBe(true)
  })

  it('loads the DEM range the route needs through the loader it is given', async () => {
    const loadGrid = vi.fn(async (range: DemTileRange) => rampGrid(range))
    const sampler = demTileSampler({ loadGrid, zoom: 13 })
    const heights = await sampler.sample(LINE)
    expect(loadGrid).toHaveBeenCalledTimes(1)
    expect(loadGrid.mock.calls[0][0].zoom).toBe(13)
    expect(heights.every(Number.isFinite)).toBe(true)
  })

  it('drops to a coarser zoom for a long route, and refuses one too long for tiles', () => {
    const long: LngLat[] = [
      [-123.5, 53.5],
      [-122.0, 54.5],
    ]
    const range = demRangeFor(long, 13, 64)!
    expect(range.zoom).toBeLessThan(13)
    expect((range.maxX - range.minX + 1) * (range.maxY - range.minY + 1)).toBeLessThanOrEqual(64)
    expect(
      demRangeFor(
        [
          [-130, 49],
          [-115, 60],
        ],
        13,
        16,
      ),
    ).toBeNull()
  })

  it('asks Open-Meteo in batches of 100 with the fetch it is given', async () => {
    const urls: string[] = []
    const fetch: FetchLike = async (url) => {
      urls.push(url)
      const count = new URL(url).searchParams.get('latitude')!.split(',').length
      return {
        ok: true,
        status: 200,
        json: async () => ({ elevation: Array.from({ length: count }, (_, i) => 700 + i) }),
      }
    }
    const points: LngLat[] = Array.from({ length: 150 }, (_, i) => [-122 + i * 0.001, 54])
    const heights = await openMeteoSampler({ fetch }).sample(points)
    expect(urls).toHaveLength(2)
    expect(heights).toHaveLength(150)
    expect(heights[100]).toBe(700)
  })

  it('reads an Open-Meteo answer strictly for trails and leniently for routes', () => {
    expect(openMeteoElevationUrl([[-122.12345, 53.98765]])).toBe(
      'https://api.open-meteo.com/v1/elevation?latitude=53.9877&longitude=-122.1235',
    )
    expect(() => openMeteoElevationUrl(Array.from({ length: OPEN_METEO_MAX_POINTS + 1 }, () => [0, 0]))).toThrow()
    expect(() => openMeteoElevations({ elevation: [1, 99999] }, 2)).toThrow('Incomplete elevation data.')
    expect(openMeteoElevations({ elevation: [1, 99999] }, 2, false)).toEqual([1, Number.NaN])
    expect(() => openMeteoElevations({ elevation: [1] }, 2, false)).toThrow()
  })

  it('stops when aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(gridSampler(new ElevationGrid(demRangeFor(LINE)!)).sample(LINE, controller.signal)).rejects.toThrow(
      'Cancelled',
    )
  })
})
