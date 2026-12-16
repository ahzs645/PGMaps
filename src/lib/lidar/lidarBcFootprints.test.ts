import { describe, expect, it } from 'vitest'

import { footprintsUrl, parseFootprints, readFootprints } from './lidarBcFootprints'

const square = (x: number, y: number, size = 1) => [
  [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
    [x, y],
  ],
]
const area = { type: 'Polygon' as const, coordinates: square(-125, 54) }
const feature = (year: unknown, ...polygons: number[][][][]) => ({
  type: 'Feature',
  properties: { YEAR_: year },
  geometry: { type: 'MultiPolygon', coordinates: polygons },
})

describe('LidarBC acquisition footprints', () => {
  it('asks layer 0 for the area’s box', () => {
    const url = new URL(footprintsUrl(area))
    expect(url.pathname).toMatch(/LiDAR_BC_S3_Public\/FeatureServer\/0\/query$/)
    expect(url.searchParams.get('geometry')).toBe('-125,54,-124,55')
  })

  it('keeps the polygons near the area, by year, oldest first', () => {
    const read = parseFootprints(
      { features: [feature(2021, square(-124.5, 54.5)), feature(2018, square(-125, 54), square(-130, 50))] },
      area,
    )
    expect(read.map(({ year, shape }) => [year, shape.coordinates.length])).toEqual([
      [2018, 1],
      [2021, 1],
    ])
    expect(parseFootprints({ features: [feature(2018, square(-130, 50))] }, area)).toEqual([])
  })

  it('refuses an error, an answer cut short and a footprint with no year', () => {
    expect(() => parseFootprints({ error: { message: 'busy' } }, area)).toThrow('busy')
    expect(() => parseFootprints({}, area)).toThrow()
    expect(() => parseFootprints({ features: [], properties: { exceededTransferLimit: true } }, area)).toThrow('short')
    expect(() => parseFootprints({ features: [feature(null, square(-125, 54))] }, area)).toThrow('year')
  })

  it('reports an HTTP failure', async () => {
    const down = (async () => new Response('', { status: 503 })) as typeof fetch
    await expect(readFootprints(area, down)).rejects.toThrow('503')
  })
})
