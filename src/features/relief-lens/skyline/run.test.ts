import { describe, expect, it, vi } from 'vitest'
import type { DemTileLoad } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import { groundWindowLngLat, type GroundWindow } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import { computeSkyline, localSphere } from '@pgmaps/geo-toolkit/terrain/skyline'
import { computeViewshed } from '@/features/terrain-viewshed/model'
import { demResolutionMeters, lngLatToMercator, mercatorToLngLat } from '@/lib/forestry/terrain/terrain'
import { createSkylineClient, serveSkylines, type SkylineWorkerMessage, type SkylineWorkerReply } from './client'
import { createSkylineRunner, skylineBuffers, type SkylineRequest, type SkylineUpdate } from './run'

const PLACE = { lng: -122.75, lat: 53.917 }
const request: SkylineRequest = {
  observer: { ...PLACE, eyeMeters: 1.6 },
  rangeMeters: 60_000,
  refraction: 0.13,
  maxTiles: 24,
  bearings: 90,
  seenCells: 64,
}
const flat = new Float32Array(512 * 512).fill(600)
const flatTiles: DemTileLoad = async () => flat
const nothing = { update: () => {}, peaks: () => {}, error: () => {} }

/** Waits for a check to hold, a few hundred turns at most. */
async function until(check: () => boolean) {
  for (let i = 0; i < 2000 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5))
  expect(check()).toBe(true)
}

describe('running a skyline', () => {
  it('sends near rings first and the whole range last', async () => {
    const updates: SkylineUpdate[] = []
    const peak = { name: 'Here', ...PLACE, lat: PLACE.lat + 0.02 }
    await createSkylineRunner(flatTiles).run(
      request,
      () => [peak],
      (update) => updates.push(update),
      new AbortController().signal,
    )
    expect(updates.length).toBeGreaterThan(1)
    expect(updates.map((update) => update.final)).toEqual([...updates.slice(1).map(() => false), true])
    const reached = updates.map((update) => update.timing.rangeMeters)
    expect(reached).toEqual([...reached].sort((a, b) => a - b))
    expect(reached[reached.length - 1]).toBe(60_000)
    expect(updates[updates.length - 1].timing.tiles).toBeLessThanOrEqual(24)
    expect(updates[0].peaks[0].peak.name).toBe('Here')
  })

  it('stops at a cancel, and says when there is no ground', async () => {
    const stop = new AbortController()
    const emit = vi.fn(() => stop.abort())
    await createSkylineRunner(flatTiles).run(request, () => [], emit, stop.signal)
    expect(emit).toHaveBeenCalledTimes(1)
    await expect(
      createSkylineRunner(async () => null).run(
        request,
        () => [],
        () => {},
        new AbortController().signal,
      ),
    ).rejects.toThrow(/no elevation data/)
  })
})

describe('worker and page thread', () => {
  const here = (load: DemTileLoad) => async (reply: (message: SkylineWorkerReply) => void) =>
    serveSkylines(createSkylineRunner(load), skylineBuffers, { postMessage: reply })

  it('works on the page when a worker cannot start, or fails later', async () => {
    const updates: SkylineUpdate[] = []
    const listener = { ...nothing, update: (update: SkylineUpdate) => updates.push(update) }
    createSkylineClient(() => {
      throw new Error('blocked')
    }, here(flatTiles)).run(request, [], listener)
    await until(() => updates.some((update) => update.final))

    updates.length = 0
    const worker = { postMessage: vi.fn(), terminate: vi.fn() } as unknown as Worker
    createSkylineClient(() => worker, here(flatTiles)).run(request, [], listener)
    expect(worker.postMessage).toHaveBeenCalledTimes(1)
    worker.onerror?.call(worker, {} as ErrorEvent)
    expect(worker.terminate).toHaveBeenCalled()
    await until(() => updates.some((update) => update.final))
  })

  it('ignores answers to a run that was replaced', () => {
    const sent: SkylineWorkerMessage[] = []
    const worker = { postMessage: (m: SkylineWorkerMessage) => sent.push(m), terminate: () => {} } as unknown as Worker
    const client = createSkylineClient(() => worker, here(flatTiles))
    const error = vi.fn()
    client.run(request, [], { ...nothing, error })
    client.run(request, [], { ...nothing, error })
    const answer = (id: number) =>
      worker.onmessage?.call(worker, { data: { type: 'error', id, message: 'x' } } as MessageEvent)
    answer(sent[0].id)
    expect(error).not.toHaveBeenCalled()
    answer(sent[1].id)
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('drops the reads of a cancelled run', async () => {
    const signals: AbortSignal[] = []
    const load: DemTileLoad = (_dem, _tile, signal) => {
      if (signal) signals.push(signal)
      return new Promise(() => {})
    }
    const serve = serveSkylines(createSkylineRunner(load), skylineBuffers, { postMessage: () => {} })
    serve({ type: 'run', id: 1, request, peaks: [] })
    await until(() => signals.length > 0)
    serve({ type: 'cancel', id: 1 })
    expect(signals.every((signal) => signal.aborted)).toBe(true)
  })
})

describe('against the terrain viewshed', () => {
  it('gives the same horizon on the same hills', () => {
    const sphere = localSphere(PLACE.lng, PLACE.lat)
    // Smooth hills a few kilometres across, rising outwards, with no edge for the grid's cells to blur.
    const height = (lng: number, lat: number) => {
      const { bearing, distanceMeters } = sphere.to(lng, lat)
      const east = distanceMeters * Math.sin((bearing * Math.PI) / 180),
        north = distanceMeters * Math.cos((bearing * Math.PI) / 180)
      return 600 + Math.hypot(distanceMeters, 2000) / 60 + 90 * Math.sin(east / 900) * Math.cos(north / 1100)
    }
    const zoom = 10,
      cell = demResolutionMeters(PLACE.lat, zoom),
      world = 256 * 2 ** zoom,
      half = Math.ceil(15_000 / cell) + 3,
      size = 2 * half + 1
    const [mx, my] = lngLatToMercator(PLACE.lng, PLACE.lat)
    const col = Math.floor(mx * world) - half,
      row = Math.floor(my * world) - half
    const [west, north] = mercatorToLngLat(col / world, row / world),
      [east, south] = mercatorToLngLat((col + size) / world, (row + size) / world)
    const window: GroundWindow = {
      width: size,
      height: size,
      elevations: new Float32Array(size * size),
      cellSizeMeters: cell,
      center: [PLACE.lng, PLACE.lat],
      bounds: [west, south, east, north],
      centerCell: [mx * world - 0.5 - col, my * world - 0.5 - row],
      demZoom: zoom,
    }
    for (let r = 0; r < size; r++)
      for (let c = 0; c < size; c++) window.elevations[r * size + c] = height(...groundWindowLngLat(window, c, r))
    const skyline = computeSkyline(request.observer, [{ window, fromMeters: 0, toMeters: 15_000 }], { bearings: 720 })!
    const viewshed = computeViewshed(
      { elevationAt: height },
      { observer: PLACE, radiusMeters: 15_000, heightA: 1.6, heightB: 1.6 },
      cell,
      16,
    )
    expect(viewshed.horizonA).toHaveLength(720)
    const apart = Array.from(viewshed.horizonA, (value, i) => Math.abs(value - skyline.altitude[i]))
    apart.sort((a, b) => a - b)
    expect(Math.max(...viewshed.horizonA)).toBeGreaterThan(1)
    expect(apart[360]).toBeLessThan(0.01)
    expect(apart[719]).toBeLessThan(0.05)
  })
})
