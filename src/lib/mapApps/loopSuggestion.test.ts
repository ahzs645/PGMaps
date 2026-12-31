import { expect, it, vi } from 'vitest'
import type { MiniAppManifest } from './miniApp'
import {
  hikingLocation,
  nearestPath,
  routeClimb,
  routeGaps,
  routeSummary,
  tappedPlace,
  type RouteRequest,
  loopTrailLabel,
  readPlan,
  type LoopRequest,
} from './loopSuggestion'

const fix = { lon: -122.8, lat: 53.9, accuracyM: 10, at: 100000 }

it('keeps the loop footer compact even for long routes and flags a shared approach', () => {
  const names = Array.from({ length: 14 }, (_, i) => 'Trail ' + i)
  expect(loopTrailLabel({ names, approachMetres: 0 })).toBe('14 trails')
  expect(loopTrailLabel({ names: ['Lake'], approachMetres: 49.8 })).toBe('1 trail · 50 m retraced')
  expect(loopTrailLabel({ names: [], approachMetres: 0 })).toBe('Loop details')
})

it('accepts only a recent, sufficiently precise fix and leaves manual planning available', () => {
  expect(hikingLocation(fix, 100005)).toEqual([-122.8, 53.9])
  for (const unavailable of [null, { ...fix, at: 0 }, { ...fix, accuracyM: 350 }]) {
    expect(() => hikingLocation(unavailable, 100005)).toThrow(/choose a start on the map/)
  }
})

function setup() {
  const manifest: MiniAppManifest = {
    id: 'test',
    format: 'pgmaps-minimap-v2',
    title: 'Test',
    description: '',
    attribution: '',
    bounds: [-123, 53, -122, 54],
    layers: [],
  }
  const request = {
    manifest,
    layers: ['trails'],
    goal: { minutes: 45 },
    tiles: vi.fn(() => {
      throw Error('Unexpected archive read')
    }),
    locate: vi.fn(async (): Promise<[number, number]> => [-120, 50]),
    finish: vi.fn(),
  } satisfies LoopRequest
  return request
}

it('does not request a location if all hiking layers are hidden, or look up tiles outside coverage', async () => {
  const request = setup()
  const { signal } = new AbortController()
  await readPlan({ ...request, layers: [] }, signal)
  expect(request.locate).not.toHaveBeenCalled()
  expect(request.finish).toHaveBeenCalledWith({ error: expect.stringMatching(/legend/) })
  await readPlan(request, signal)
  expect(request.finish).toHaveBeenCalledWith({ error: expect.stringMatching(/outside/) })
  expect(request.tiles).not.toHaveBeenCalled()
})

it('ignores a late location after dismissing the sheet or changing the route goal', async () => {
  const request = setup()
  const controller = new AbortController()
  const job = readPlan(request, controller.signal)
  controller.abort()
  await job
  expect(request.finish).not.toHaveBeenCalled()
  expect(request.tiles).not.toHaveBeenCalled()
})

it('needs a destination inside the map before reading a route, and never asks for a location first', async () => {
  const { manifest, layers, tiles, locate, finish } = setup()
  const request = { manifest, layers, tiles, locate, finish, to: [-110, 50] as [number, number] } satisfies RouteRequest
  await readPlan(request, new AbortController().signal)
  expect(request.finish).toHaveBeenCalledWith({ error: expect.stringMatching(/Destination outside/) })
  expect(request.locate).not.toHaveBeenCalled()
  expect(request.tiles).not.toHaveBeenCalled()
})

it('takes a parking lot, a trail or bare ground as a place', () => {
  const layer = { label: '', color: '#123456', count: 1, visible: true }
  const manifest: MiniAppManifest = {
    ...setup().manifest,
    layers: [
      { ...layer, id: 'trails', label: 'Trails', geometry: 'line' },
      { ...layer, id: 'parking', label: 'Parking', geometry: 'point' },
    ],
  }
  const lot = { name: '18th and Foothills', layer_id: 'parking', longitude: -122.8, latitude: 53.9 }
  const trail = { name: 'Wolf', layer_id: 'trails', trail: JSON.stringify({ at: [-122.8, 53.9] }) }
  const tap: [number, number] = [-122.8001, 53.9001]
  expect(tappedPlace([{ properties: trail }, { properties: lot }], manifest, tap)).toEqual({
    point: [-122.8, 53.9],
    name: '18th and Foothills',
  })
  expect(tappedPlace([{ properties: trail }], manifest, tap)).toEqual({ point: tap, name: 'Point on Wolf' })
  expect(tappedPlace([], manifest, tap)).toEqual({ point: tap, name: 'Point on the map' })
})

it('describes a route with its hills, unknown climb and the gaps it leaves out', () => {
  const route = {
    path: [],
    names: [],
    metres: 3890,
    minutes: 84,
    climb: 126,
    descent: 95,
    startDistance: 19,
    endDistance: 157,
  }
  expect(routeSummary(route)).toMatch(/^3\.89? km · 1 h 24 min$/)
  expect(routeClimb(route)).toBe('126 m up · 95 m down')
  expect(routeClimb({})).toBe('Climb unknown')
  expect(routeGaps(route)).toBe('157 m from the trail to the destination (not included).')
  expect(routeGaps({ startDistance: 3, endDistance: 0 })).toBe('')
})

it('keeps a shared stretch with the chosen route and picks another only off it', () => {
  const chosen = {
    path: [
      [0, 0],
      [0.01, 0],
      [0.02, 0],
    ] as [number, number][],
  }
  const other = {
    path: [
      [0, 0],
      [0.01, 0],
      [0.01, 0.01],
    ] as [number, number][],
  }
  expect(nearestPath([chosen, other], [0.005, 0.00001], 15)).toBe(chosen)
  expect(nearestPath([chosen, other], [0.01, 0.005], 15)).toBe(other)
  expect(nearestPath([chosen, other], [0.05, 0.05], 15)).toBeUndefined()
})
