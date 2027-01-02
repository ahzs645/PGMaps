import { afterEach, expect, it, vi } from 'vitest'
import { fromGeo, outlinesIn, toGeo } from './pgCity'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

const origin: [number, number] = [-122.746, 53.916]
const square = (x: number, y: number): [number, number][] => [
  [x, y],
  [x + 10, y],
  [x + 10, y + 10],
  [x, y + 10],
  [x, y],
]

it('keeps outlines that meet the bounds, in longitude and latitude', () => {
  const [west, north] = toGeo([0, 0], origin)
  const [east, south] = toGeo([100, 100], origin)
  const items = [
    { code: 'inside', rings: [square(50, 50), square(52, 52)] },
    { code: 'crossing', rings: [square(-5, 50)] },
    { code: 'beside', rings: [square(-10, 50)] },
    { code: 'below', rings: [square(50, 120)] },
  ]
  const found = outlinesIn(items, origin, [west, south, east, north])
  expect(found.map(({ item }) => item.code)).toEqual(['inside', 'crossing'])
  expect(found[0].geometry.coordinates).toHaveLength(2)
  const [x, y] = fromGeo(found[0].geometry.coordinates[0][0] as [number, number], origin)
  expect([x, y]).toEqual([expect.closeTo(50, 3), expect.closeTo(50, 3)])
})

it('downloads the sheet once and tries again after a failure', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response('no', { status: 503 }))
  fetch.mockImplementation(async () => Response.json({ asOf: '2026-12-31', origin, buildings: [], zones: [] }))
  vi.stubGlobal('fetch', fetch)
  const { citySheet } = await import('./pgCitySheet')
  await expect(citySheet()).rejects.toThrow()
  const [a, b] = await Promise.all([citySheet(), citySheet()])
  expect(a).toBe(b)
  expect(fetch).toHaveBeenCalledTimes(2)
})
