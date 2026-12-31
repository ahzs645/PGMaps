import { describe, expect, it } from 'vitest'
import { lidarBcDemEvidence } from './lidarBcDemEvidence'
import type { Coordinate } from './types'

const square = (w: number, s: number, e: number, n: number) => ({
  type: 'Polygon',
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
})
// The reference block's roads: under sheet 093i003, whose 2019 survey flew only its south-west square.
const ring: Coordinate[] = [
  [-121.56, 54.05],
  [-121.51, 54.05],
  [-121.51, 54.09],
  [-121.56, 54.09],
]
const SHEET_URL = 'https://nrs.objectstore.gov.bc.ca/gdwuts/093/093i/2019/dem/bc_093i003_xli1m_utm10_2019.tif'

describe('whether a listed DEM tile can hold elevations under a road', () => {
  it('calls the 093i003 sheet likely empty under the reference roads', async () => {
    const asked: string[] = []
    const fetcher = (async (url: string, init: { body: URLSearchParams }) => {
      const layer = /FeatureServer\/(\d)/.exec(url)![1]
      asked.push(layer)
      if (init.body.get('returnCountOnly')) return Response.json({ count: 6104 })
      const features =
        layer === '6'
          ? [
              {
                type: 'Feature',
                geometry: square(-121.6, 54.0, -121.4, 54.1),
                properties: {
                  OBJECTID: 1,
                  maptile: '093i003',
                  year: 2019,
                  oper_name: 'NDMP Floodplains 2019',
                  s3Url: SHEET_URL,
                },
              },
            ]
          : []
      return Response.json({ type: 'FeatureCollection', features })
    }) as unknown as typeof fetch
    const evidence = await lidarBcDemEvidence(ring, fetcher)
    expect(evidence.get(SHEET_URL)).toEqual({ verdict: 'likely-empty', withPointClouds: 0 })
    // Point clouds and the two DEM grids only, then the survey's point-cloud count.
    expect([...new Set(asked)].sort()).toEqual(['4', '5', '6'])
  })
})
