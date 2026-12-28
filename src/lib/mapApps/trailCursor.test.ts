import { expect, it } from 'vitest'
import { tracePoint, trailTrace } from './trailTerrain'
import { miniMapHits } from './miniMapSelection'
import { parkingIcon, parkingLocation } from './miniMapParking'
import type { MiniAppManifest } from './miniApp'

const line = (coordinates: number[][]): GeoJSON.Feature => ({
  type: 'Feature',
  id: 7,
  properties: {},
  geometry: { type: 'LineString', coordinates },
})
const target = { layer: 'trail', id: 7, length: 445 }
it('scrubs by ground distance around a bend, even with repeated vertices', () => {
  const trace = trailTrace(target, [
    line([
      [0, 0],
      [0, 0],
      [0, 0.001],
      [0.003, 0.001],
    ]),
  ])!
  expect(tracePoint(trace, 0)).toEqual([0, 0])
  const mid = tracePoint(trace, 0.5)
  expect(mid[0]).toBeCloseTo(0.001, 7)
  expect(mid[1]).toBeCloseTo(0.001, 7)
  expect(tracePoint(trace, 1)).toEqual([0.003, 0.001])
})
it('rejects unrelated and clipped fragments instead of extrapolating a position', () => {
  expect(
    trailTrace(target, [
      line([
        [0, 0],
        [0, 0.001],
      ]),
      {
        ...line([
          [0, 0],
          [0.004, 0],
        ]),
        id: 8,
      },
    ]),
  ).toBeUndefined()
})
it('selects the parking symbol over a line on web and native and keeps exact source coordinates', () => {
  const manifest: MiniAppManifest = {
    format: 'pgmaps-minimap-v2',
    title: 'Mini map',
    id: 'test',
    description: 'Test',
    attribution: 'Test',
    bounds: [-123, 53, -122, 54],
    layers: [
      { id: 'parking', label: 'Parking', geometry: 'point', color: '#159FD5', visible: true, count: 1 },
      { id: 'trail', label: 'Trails', geometry: 'line', color: '#159FD5', visible: true, count: 1 },
    ],
  }
  for (const native of [true, false]) {
    const items = miniMapHits(
      [
        { id: 7, sourceLayer: 'trail', properties: { name: 'Line' } },
        {
          id: 11,
          sourceLayer: native ? undefined : 'parking',
          properties: {
            layer_id: native ? 'parking' : undefined,
            name: 'Test lot',
            longitude: -122.80851,
            latitude: 53.90021,
          },
        },
      ],
      manifest,
    )
    expect(items).toHaveLength(1)
    expect(items[0].parking).toEqual([-122.80851, 53.90021])
    const [longitude, latitude] = items[0].parking!
    const place = parkingLocation({ ...items[0], longitude, latitude })
    expect(place.coordinates).toBe('53.90021, -122.80851')
    expect(place.directions).toContain('travelmode=driving&destination=53.90021,-122.80851')
    expect(place.url).toContain('query=53.90021,-122.80851')
  }
  const { width, height, data } = parkingIcon()
  expect(data).toHaveLength(width * height * 4)
  expect(data[3]).toBe(0)
})
