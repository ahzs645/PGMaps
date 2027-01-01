import { describe, expect, it } from 'vitest'
import {
  classEdgesNear,
  modelledChannelWidthM,
  parseFwaWidthSegment,
  widthEstimateAt,
  type FwaWidthSegment,
} from './modelledWidth'
import { buildFwaWidthQuery, fetchWidthEstimate } from './modelledWidthService'
import type { Coordinate } from './types'

// A stream running east along 54° N, and a second, parallel one 100 m north.
const line: Coordinate[] = [
  [-122.8, 54],
  [-122.79, 54],
]
const north = (m: number): Coordinate => [-122.795, 54 + m / 111_195]
const feature = (props: Record<string, unknown>, coordinates: Coordinate[] = line) => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: coordinates.map((c) => [...c, 700]) },
  properties: { linear_feature_id: 1, blue_line_key: 10, stream_order: 2, gradient: 0.03, ...props },
})
const segment = (props: Record<string, unknown>, coordinates?: Coordinate[]) =>
  parseFwaWidthSegment(feature(props, coordinates)) as FwaWidthSegment

describe('modelled channel width', () => {
  it('reproduces bcfishpass widths the FWA API serves', () => {
    // Segments it modelled round Prince George: area ha, precipitation mm, its width m.
    for (const [area, map, width] of [
      [815.83, 565, 2.74],
      [31.52, 570, 0.63],
      [3084.62, 593, 5.15],
      [8050.05, 576, 7.88],
    ])
      expect(Math.abs(Math.log(modelledChannelWidthM(area, map)! / width))).toBeLessThan(0.15)
    expect(modelledChannelWidthM(0, 600)).toBeNull()
  })

  it('names the class edges an estimate is too close to', () => {
    expect(classEdgesNear(1.4)).toEqual([1.5])
    expect(classEdgesNear(3.9)).toEqual([3, 5])
    expect(classEdgesNear(10)).toEqual([])
  })

  it('uses the served width and says where it came from', () => {
    const modelled = widthEstimateAt(north(5), [segment({ channel_width: 2.74, channel_width_source: 'MODELLED' })])!
    expect(modelled).toMatchObject({ widthM: 2.74, source: 'bcfishpass-model', nearEdgesM: [3] })
    expect(modelled.rangeM[0]).toBeCloseTo(1.94, 2)
    const field = widthEstimateAt(north(5), [
      segment({
        channel_width: 3.4,
        channel_width_source: 'FIELD_MEASURMENT',
        upstream_area_ha: 815.83,
        map_upstream: 565,
      }),
    ])!
    expect(field).toMatchObject({ source: 'bcfishpass-field', rangeM: [3.4, 3.4] })
    expect(field.formulaM).toBeCloseTo(2.74, 0)
  })

  it('applies the formula where the API has no width, and gives none without its inputs', () => {
    const est = widthEstimateAt(north(5), [segment({ upstream_area_ha: 45.47, map_upstream: 601 })])!
    expect(est.source).toBe('formula')
    expect(est.widthM).toBeCloseTo(0.76, 2)
    expect(widthEstimateAt(north(5), [segment({ upstream_area_ha: null, map_upstream: 601 })])).toBeNull()
  })

  it('takes the nearest segment within reach, on the blue line asked for', () => {
    const other = line.map(([x, y]) => [x, y + 100 / 111_195] as Coordinate)
    const segments = [
      segment({ channel_width: 1, channel_width_source: 'MODELLED' }),
      segment({ linear_feature_id: 2, blue_line_key: 20, channel_width: 30, channel_width_source: 'MODELLED' }, other),
    ]
    expect(widthEstimateAt(north(70), segments)?.widthM).toBe(30)
    expect(widthEstimateAt(north(30), segments, 10)?.widthM).toBe(1)
    expect(widthEstimateAt(north(200), segments)).toBeNull()
  })

  it('refuses features without an id, blue line or line', () => {
    expect(parseFwaWidthSegment(feature({ linear_feature_id: null }))).toBeNull()
    expect(parseFwaWidthSegment({ ...feature({}), geometry: { type: 'Point', coordinates: [0, 0] } })).toBeNull()
  })
})

describe('FWA API read', () => {
  it('asks for a 60 m box, on one blue line when given', () => {
    const url = new URL(buildFwaWidthQuery([-122.795, 54], 356363814))
    const [w, s, e, n] = url.searchParams.get('bbox')!.split(',').map(Number)
    expect((e - w) * 111_320 * Math.cos((54 * Math.PI) / 180)).toBeCloseTo(120, 0)
    expect((n - s) * 110_574).toBeCloseTo(120, 0)
    expect(url.searchParams.get('blue_line_key')).toBe('356363814')
    expect(() => buildFwaWidthQuery([200, 54])).toThrow()
  })

  it('reads the answer into an estimate, and reports a failed read', async () => {
    const body = JSON.stringify({ features: [feature({ channel_width: 5.15, channel_width_source: 'MODELLED' })] })
    const ok = (async () => new Response(body, { status: 200 })) as typeof fetch
    expect(await fetchWidthEstimate(north(5), { fetcher: ok })).toMatchObject({ widthM: 5.15, nearEdgesM: [5] })
    const down = (async () => new Response('', { status: 502 })) as typeof fetch
    await expect(fetchWidthEstimate(north(5), { fetcher: down })).rejects.toThrow('502')
  })
})
