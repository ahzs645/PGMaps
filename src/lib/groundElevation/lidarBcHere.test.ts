import { expect, it } from 'vitest'
import { lidarBcHere } from './lidarBcHere'

it('lists the files under a view, newest first, and only the Province’s', async () => {
  const tile = (OBJECTID: number, year: number, s3Url: string) => ({
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [] },
    properties: { OBJECTID, year, s3Url, maptile: '093g099', filename: 'a.tif' },
  })
  const bodies: string[] = []
  const fetcher = (async (url: string, init: { body: URLSearchParams }) => {
    bodies.push(init.body.get('geometry')!)
    const features = url.includes('/5/')
      ? [
          tile(1, 2019, 'https://nrs.objectstore.gov.bc.ca/gdwuts/a.tif'),
          tile(2, 2024, 'https://nrs.objectstore.gov.bc.ca/gdwuts/b.tif'),
          tile(3, 2025, 'https://elsewhere.example/b.tif'),
        ]
      : []
    return new Response(JSON.stringify({ type: 'FeatureCollection', features }))
  }) as unknown as typeof fetch
  const files = await lidarBcHere([-122.4, 53.9, -122.3, 54], fetcher)
  expect(files.map((f) => f.year)).toEqual([2024, 2019])
  expect(JSON.parse(bodies[0]).rings[0]).toHaveLength(5)
})
