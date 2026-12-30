import { expect, it, vi } from 'vitest'
import { municipalBuildings, municipalBuildingsUrl, MUNICIPAL_CREDIT } from './municipal'
import type { CityPoint } from './types'

const pg = { name: 'Prince George', lng: -122.749, lat: 53.9114 }
const deg = (6371008.8 * Math.PI) / 180
const signal = new AbortController().signal

function ring(points: CityPoint[]) {
  return [...points, points[0]].map(([x, y]) => [
    pg.lng + x / (deg * Math.cos((pg.lat * Math.PI) / 180)),
    pg.lat + y / deg,
  ])
}

const shell = ring([
  [-40, -40],
  [40, -40],
  [40, 40],
  [-40, 40],
])
const hole = ring([
  [-20, -20],
  [-20, 20],
  [20, 20],
  [20, -20],
])
const polygon = { type: 'Polygon', coordinates: [shell, hole] }
const properties = {
  Name: ' Shop ',
  BuildingHeight: 8.92,
  TopElevation: 580.15,
  GroundElevation: 571.22,
  hide: 0,
}

function response(features: unknown[], extra = {}) {
  return vi.fn<typeof fetch>(async () => Response.json({ type: 'FeatureCollection', features, ...extra }))
}

it('queries the exact WGS84 square and keeps reported heights, with the municipal rounding tolerance', async () => {
  const request = response([
    { properties, geometry: polygon },
    { properties: { ...properties, hide: 1 }, geometry: polygon },
    { properties: { ...properties, BuildingHeight: null }, geometry: polygon },
  ])
  const buildings = await municipalBuildings(pg, signal, request)
  const url = new URL(municipalBuildingsUrl(pg))
  expect(request).toHaveBeenCalledExactlyOnceWith(url.href, { signal })
  expect(url.pathname).toMatch(/OpenData_Cadastre\/FeatureServer\/7\/query$/)
  expect(url.searchParams.get('geometry')).toBe('-122.7566338373,53.9069033982,-122.7413661627,53.9158966018')
  expect(url.searchParams.get('outSR')).toBe('4326')
  expect(url.searchParams.get('orderByFields')).toBe('OBJECTID ASC')
  expect(buildings).toHaveLength(1)
  expect(buildings[0]).toMatchObject({ name: 'Shop', height: 8.92, estimated: false })
  expect(buildings[0].rings).toHaveLength(2)
  expect(buildings[0].rings[0][0]).toEqual([-40, -40])
  expect(MUNICIPAL_CREDIT).toBe(
    'Contains information licensed under the Open Government License – City of Prince George.',
  )
})

it('keeps disjoint pieces of a clipped footprint and drops buildings entirely outside the square', async () => {
  const edge = ring([
    [-20, 490],
    [-10, 490],
    [-10, 506],
    [10, 506],
    [10, 490],
    [20, 490],
    [20, 512],
    [-20, 512],
  ])
  const outside = ring([
    [501, 0],
    [510, 0],
    [510, 10],
    [501, 10],
  ])
  const geometry = { type: 'MultiPolygon', coordinates: [[edge], [outside]] }
  const result = await municipalBuildings(pg, signal, response([{ properties, geometry }]))
  expect(result).toHaveLength(2)
  for (const building of result) {
    expect(building.rings[0].every(([x, y]) => Math.abs(x) <= 20 && y >= 490 && y <= 500)).toBe(true)
    expect(building.rings[0].some(([, y]) => y === 500)).toBe(true)
    expect(building.height).toBe(8.92)
  }
})

it('rejects truncated, empty or internally inconsistent layers without estimating a replacement', async () => {
  const features = [{ properties, geometry: polygon }]
  for (const request of [
    response(features, { properties: { exceededTransferLimit: true } }),
    response(features, { exceededTransferLimit: true }),
    response([]),
    response([{ properties: { ...properties, BuildingHeight: 9.5 }, geometry: polygon }]),
    response([{ properties, geometry: { type: 'Point', coordinates: [0, 0] } }]),
  ]) {
    await expect(municipalBuildings(pg, signal, request)).rejects.toThrow(/incomplete or inconsistent/)
  }
})

it('honours cancellation and provider errors', async () => {
  const request = vi.fn<typeof fetch>(async () => new Response(null, { status: 503 }))
  const controller = new AbortController()
  controller.abort()
  await expect(municipalBuildings(pg, controller.signal, request)).rejects.toMatchObject({ name: 'AbortError' })
  expect(request).not.toHaveBeenCalled()
  await expect(municipalBuildings(pg, signal, request)).rejects.toThrow(/503/)
})
