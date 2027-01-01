import { afterEach, describe, expect, it, vi } from 'vitest'

import { loadYear } from './live'

function scene(date: string, cloud = 5, baseline = '05.10') {
  return {
    id: `S2_${date}`,
    properties: {
      datetime: `${date}T19:09:21.024000Z`,
      'eo:cloud_cover': cloud,
      's2:processing_baseline': baseline,
    },
  }
}

function pixel(scl = 4, red: number | null = 1475) {
  // Raw Planetary Computer DNs near Prince George, July 8 2024. Shuffle
  // response order to ensure the band names drive the calculation.
  return Response.json({
    band_names: ['B08_b1', 'B11_b1', 'SCL_b1', 'B04_b1', 'B12_b1'],
    values: [3956, 3263, scl, red, 2231],
  })
}

function run(signal = new AbortController().signal, progress = vi.fn()) {
  return loadYear(-122.815, 53.755, 2024, signal, progress)
}

afterEach(() => vi.unstubAllGlobals())

describe('Planetary Computer point time series', () => {
  it('uses one GET per sampled month, chooses low cloud, applies the baseline shift and returns chronological samples', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          features: [scene('2024-07-30', 55), scene('2024-07-08', 0.01), scene('2024-06-15', 10, '03.00')],
        }),
      )
      .mockResolvedValueOnce(pixel(5))
      .mockResolvedValueOnce(pixel())
    vi.stubGlobal('fetch', fetch)
    const progress = vi.fn()
    const { samples, failed } = await run(undefined, progress)
    expect(fetch).toHaveBeenCalledTimes(3)
    const query = new URL(fetch.mock.calls[0][0]).searchParams
    expect(JSON.parse(query.get('intersects')!)).toEqual({ type: 'Point', coordinates: [-122.815, 53.755] })
    expect(query.get('datetime')).toEqual('2024-01-01T00:00:00Z/2024-12-31T23:59:59Z')
    expect(new URL(fetch.mock.calls[2][0]).searchParams.getAll('assets')).toEqual(['B04', 'B08', 'B11', 'B12', 'SCL'])
    expect(failed).toBe(0)
    expect(samples.map((s) => s.date)).toEqual(['2024-06-15', '2024-07-08'])
    expect(samples[0].ndvi).toBeCloseTo((3956 - 1475) / (3956 + 1475))
    expect(samples[1]).toMatchObject({ id: 'S2_2024-07-08', clear: 1, total: 1 })
    expect(samples[1].ndvi).toBeCloseTo((2956 - 475) / (2956 + 475))
    expect(samples[1].nbr).toBeCloseTo((2956 - 1231) / (2956 + 1231))
    expect(samples[1].nbr2).toBeCloseTo((2263 - 1231) / (2263 + 1231))
    expect(progress).toHaveBeenLastCalledWith(2, 2)
  })

  it('agrees with the independently decoded AWS pixel from a saved sample on 7 August 2024', async () => {
    // S2A_10UDV_20240807_0_L2A on Earth Search has already applied the offset.
    // Compare the same 10 m red/NIR and 20 m SWIR cells, not a field median.
    const item = {
      ...scene('2024-08-07', 0.143168, '05.11'),
      id: 'S2A_MSIL2A_20240807T190911_R056_T10UDV_20240808T020449',
    }
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ features: [item] }))
        .mockResolvedValueOnce(
          Response.json({
            band_names: ['B04_b1', 'B08_b1', 'B11_b1', 'B12_b1', 'SCL_b1'],
            values: [1324, 7268, 3125, 1876, 4],
          }),
        ),
    )
    const {
      samples: [point],
    } = await run()
    expect(point.ndvi).toBeCloseTo((6268 - 324) / (6268 + 324), 6)
    expect(point.nbr).toBeCloseTo((6268 - 876) / (6268 + 876), 6)
    expect(point.nbr2).toBeCloseTo((2125 - 876) / (2125 + 876), 6)
  })

  it('keeps clouds, snow, water, masked and invalid reflectances unknown and counts request failures separately', async () => {
    const features = Array.from({ length: 7 }, (_, i) => scene(`2024-0${i + 1}-12`))
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ features }))
    for (const value of [
      pixel(9),
      pixel(11),
      pixel(6),
      pixel(5, null),
      pixel(4, 999),
      new Response(null, { status: 500 }),
      Response.json({ values: [], band_names: [] }),
    ]) {
      fetch.mockResolvedValueOnce(value)
    }
    vi.stubGlobal('fetch', fetch)
    const { samples, failed } = await run()
    expect(samples).toHaveLength(5)
    for (const sample of samples)
      expect(sample).toMatchObject({ clear: 0, total: 1, ndvi: null, nbr: null, nbr2: null })
    expect(failed).toBe(2)
  })

  it('returns an empty series without sampling when no scenes intersect the point', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ features: [] }))
    vi.stubGlobal('fetch', fetch)
    await expect(run()).resolves.toEqual({ samples: [], failed: 0 })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('cannot exceed the monthly request budget through invalid scene dates', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ features: [scene('2024-13-08')] }))
    vi.stubGlobal('fetch', fetch)
    await expect(run()).rejects.toThrow(/invalid Sentinel-2/)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('rejects truncated catalogues before sampling', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ features: [scene('2024-06-16')], links: [{ rel: 'next' }] }))
    vi.stubGlobal('fetch', fetch)
    await expect(run()).rejects.toThrow(/incomplete/)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('schedules no further months when throttled', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ features: [scene('2024-05-01'), scene('2024-06-01'), scene('2024-07-01')] }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(pixel())
    vi.stubGlobal('fetch', fetch)
    await expect(run()).rejects.toThrow(/limiting requests/)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('propagates cancellation instead of counting failed months', async () => {
    const controller = new AbortController()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ features: [scene('2024-05-01')] }))
      .mockImplementationOnce(() => {
        controller.abort()
        return pixel()
      })
    vi.stubGlobal('fetch', fetch)
    await expect(run(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })
})
