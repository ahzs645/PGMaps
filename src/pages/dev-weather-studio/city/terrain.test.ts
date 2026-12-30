import { encode } from 'fast-png'
import { afterEach, expect, it, vi } from 'vitest'
import { cityTerrain } from './terrain'
import { CITY_N } from './types'

const pg = { name: 'Prince George', lat: 53.9114, lng: -122.749 }
const van = { name: 'Vancouver', lat: 49.2834, lng: -123.1187 }
const load = (location = pg) => cityTerrain(location, new AbortController().signal)

function tile(metres: number, alpha?: number) {
  const value = Math.round((metres + 32768) * 256)
  const channels = alpha == null ? 3 : 4
  const data = new Uint8Array(256 * 256 * channels)
  for (let i = 0; i < data.length; i += channels) {
    data[i] = value >> 16
    data[i + 1] = value >> 8
    data[i + 2] = value
    if (alpha !== undefined) data[i + 3] = alpha
  }
  return new Response(Uint8Array.from(encode({ width: 256, height: 256, channels, data })))
}

afterEach(() => vi.unstubAllGlobals())

it.each([
  [pg, '12/651/1316.png', 22.4869],
  [van, '12/647/1401.png', 24.9028],
] as const)('preserves raw Terrarium fractions and DEM spacing for $name', async (location, path, spacing) => {
  const fetcher = vi.fn<typeof fetch>(async () => tile(102.75))
  const result = await cityTerrain(location, new AbortController().signal, fetcher)
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(fetcher).toHaveBeenCalledWith(
    'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + path,
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  )
  expect(result.elevation).toHaveLength(129 * 129)
  expect(result.elevation.every((v) => v === 102.75)).toBe(true)
  expect(result.resolution).toBeCloseTo(spacing, 3)
  expect(result.credit).toContain('Mapzen')
})

it('uses pixel centres at four tile seams and wraps the antimeridian without flipping rows', async () => {
  const byTile = new Map([
    ['8191/4095', -2.25],
    ['0/4095', 2.5],
    ['8191/4096', 7.5],
    ['0/4096', 11.25],
  ])
  const fetcher = vi.fn(async (url: string) => {
    const key = url.split('/13/')[1].replace('.png', '')
    expect(byTile.has(key)).toBe(true)
    return tile(byTile.get(key)!)
  })
  vi.stubGlobal('fetch', fetcher)
  const { elevation } = await load({ name: 'Date line', lng: 180, lat: 0 })
  expect(fetcher).toHaveBeenCalledTimes(4)
  expect(elevation[0]).toBe(-2.25)
  expect(elevation[CITY_N]).toBe(2.5)
  expect(elevation[CITY_N * (CITY_N + 1)]).toBe(7.5)
  expect(elevation[elevation.length - 1]).toBe(11.25)
  expect(elevation[(elevation.length - 1) / 2]).toBeCloseTo(4.75)
})

it('fails on masked samples, invalid PNGs, oversized tiles or a provider outage', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(tile(10, 0))
    .mockResolvedValueOnce(tile(-32768))
    .mockResolvedValueOnce(new Response('HTML fallback'))
    .mockResolvedValueOnce(new Response('oversize', { headers: { 'content-length': '340000' } }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetcher)
  await expect(load()).rejects.toThrow(/missing elevation/)
  await expect(load()).rejects.toThrow(/missing elevation/)
  await expect(load()).rejects.toThrow(/invalid elevation/)
  await expect(load()).rejects.toThrow(/invalid elevation/)
  await expect(load()).rejects.toThrow(/503/)
  expect(fetcher).toHaveBeenCalledTimes(5)
})

it('makes no requests for a cancelled or out-of-coverage square', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  const controller = new AbortController()
  controller.abort()
  await expect(cityTerrain(pg, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  await expect(load({ ...pg, lat: 85.05 })).rejects.toThrow(/full city square/)
  await expect(load({ ...pg, lng: NaN })).rejects.toThrow(/Web Mercator/)
  expect(fetcher).not.toHaveBeenCalled()
})
