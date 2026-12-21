import { expect, it, vi } from 'vitest'
import type { MiniAppManifest } from './miniApp'
import { hikingLocation, loopTrailLabel, readLoop, type LoopRequest } from './loopSuggestion'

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
    expect(() => hikingLocation(unavailable, 100005)).toThrow(/Map centre/)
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
  await readLoop({ ...request, layers: [] }, signal)
  expect(request.locate).not.toHaveBeenCalled()
  expect(request.finish).toHaveBeenCalledWith({ error: expect.stringMatching(/legend/) })
  await readLoop(request, signal)
  expect(request.finish).toHaveBeenCalledWith({ error: expect.stringMatching(/outside/) })
  expect(request.tiles).not.toHaveBeenCalled()
})

it('ignores a late location after dismissing the sheet or changing the route goal', async () => {
  const request = setup()
  const controller = new AbortController()
  const job = readLoop(request, controller.signal)
  controller.abort()
  await job
  expect(request.finish).not.toHaveBeenCalled()
  expect(request.tiles).not.toHaveBeenCalled()
})
