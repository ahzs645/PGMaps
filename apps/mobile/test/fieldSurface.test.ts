import { afterEach, expect, it, vi } from 'vitest'
import { fieldElevation, fieldSurface } from '../src/maps/fieldSurface'
import { readTimes } from '../src/weather/useForecast'
import { regionalCamera, regionalSources, regionalStatus } from '../src/outdoors/regional'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { ALL_ROADS_MIN_ZOOM, FSR_MIN_ZOOM, MAX_READ_DETAIL_ZOOM } from '@/maps/outdoors/bcLayers'
import type { ViewWindowState } from '@pgmaps/geo-toolkit/map/view-window'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const main = { covered: false, special: false, mini: false, local: false, saved: false, elevation: false }
it('offers streamed terrain on an online map and only local elevation on a saved one', () => {
  expect(fieldSurface(main)).toEqual({ online: true, live: true, terrain: fieldElevation.id, library: 'main' })
  expect(fieldSurface({ ...main, covered: true })).toEqual({
    online: true,
    live: false,
    terrain: fieldElevation.id,
    library: 'main',
  })
  expect(fieldElevation.tiles).toBe(MAPTERHORN_DEM.tiles)
  const saved = { ...main, saved: true, local: true }
  expect(fieldSurface(saved)).toEqual({ online: false, live: false, terrain: null, library: 'main' })
  expect(fieldSurface({ ...saved, elevation: true })).toEqual({
    online: false,
    live: false,
    terrain: 'pack-dem',
    library: 'main',
  })
  expect(fieldSurface({ ...main, local: true })).toEqual({ online: false, live: false, terrain: null, library: 'main' })
})
it('suspends the online map and hands library features to the visible mini map', () => {
  for (const saved of [false, true]) {
    const base = { ...main, saved, elevation: saved }
    expect(fieldSurface({ ...base, mini: true })).toEqual({
      online: false,
      live: false,
      terrain: null,
      library: 'mini',
    })
    expect(fieldSurface({ ...base, special: true })).toEqual({
      online: false,
      live: false,
      terrain: null,
      library: null,
    })
  }
})
it('aborts a hidden forecast after the last reader leaves and lets an immediate retry finish independently', async () => {
  const requests: AbortSignal[] = []
  vi.stubGlobal(
    'fetch',
    (_url: string, { signal }: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        requests.push(signal)
        signal.addEventListener('abort', () => reject(Error('aborted')))
      }),
  )
  const [controls, map, retry, join] = Array.from({ length: 4 }, () => new AbortController())
  const pending = [readTimes('rain', controls.signal), readTimes('rain', map.signal)]
  expect(requests).toHaveLength(1)
  controls.abort()
  expect(requests[0].aborted).toBe(false)
  map.abort()
  expect(requests[0].aborted).toBe(true)
  const next = readTimes('rain', retry.signal)
  await Promise.allSettled(pending)
  const other = readTimes('rain', join.signal)
  expect(requests).toHaveLength(2)
  retry.abort()
  expect(requests[1].aborted).toBe(false)
  join.abort()
  await Promise.allSettled([next, other])
  expect(requests[1].aborted).toBe(true)
})
it('uses the web zoom thresholds on native camera updates, reuses overscan and stops when hidden', () => {
  vi.useFakeTimers()
  const camera = regionalCamera()
  const { roads } = regionalSources(2026)
  const changed = vi.fn<(view: ViewWindowState) => void>()
  const move = (zoom: number, x = 0) => camera.update({ bounds: [-123 + x, 53.8, -122.9 + x, 53.9], zoom }, false)
  move(FSR_MIN_ZOOM - 1)
  const stop = camera.follow(roads, changed)
  vi.runAllTimers()
  expect(changed.mock.lastCall?.[0].paused).toBe(true)
  for (const zoom of [FSR_MIN_ZOOM, ALL_ROADS_MIN_ZOOM, MAX_READ_DETAIL_ZOOM + 2]) {
    move(zoom)
    vi.runAllTimers()
    expect(changed.mock.lastCall?.[0].window?.level).toBe(Math.min(zoom, MAX_READ_DETAIL_ZOOM))
  }
  changed.mockClear()
  move(MAX_READ_DETAIL_ZOOM + 2, 0.001)
  vi.runAllTimers()
  expect(changed).not.toHaveBeenCalled()
  move(11, 1)
  stop()
  vi.runAllTimers()
  expect(changed).not.toHaveBeenCalled()
  expect(regionalStatus({ state: 'ready', count: 700, truncated: true }, roads)).toContain('Partial')
})
