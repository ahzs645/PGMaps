import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { BC_REPLAY_TIME, BC_REPLAY_BOUNDS } from '../forecast/types'
import { loadBcReplay } from '../forecast/replay'
import { HOUR } from '../time'
import { camsRequest, loadCamsReplay, smokeFrame } from './cams'
import { CAMS_DOI, CAMS_LICENSE } from './camsAttribution'
import { useSmokeForecast } from './smoke'

const cams = readFileSync(new URL('./cams-bc-20261229.json.gz', import.meta.url))
const gem = readFileSync(new URL('../../../../public/weather-studio/gem-bc-20261229.json.gz', import.meta.url))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('retains the source and redistribution terms with the original 63 CAMS series', () => {
  const archive = JSON.parse(gunzipSync(cams).toString('utf8'))
  expect(archive.capturedAt).toBe('2026-12-29T19:42:13Z')
  expect(archive.model).toBe('cams_global')
  expect(archive.url).toBe(camsRequest(BC_REPLAY_BOUNDS).url)
  expect(archive.attribution).toMatch(/Copernicus.*Open-Meteo.*interpolation/)
  expect(archive.citation).toContain('10.24381/04a0b097')
  expect(archive.upstream).toContain('Neither the European Commission nor ECMWF')
  expect(archive.license).toBe(CAMS_LICENSE)
  expect(archive.dataset).toBe(CAMS_DOI)
  expect(new URL(archive.url).searchParams.has('apikey')).toBe(false)
  expect(archive.data).toHaveLength(63)
})

it('loads the BC capture only on request and agrees with all 72 paired GEM frames', { timeout: 30000 }, async () => {
  vi.useFakeTimers()
  vi.setSystemTime(Date.UTC(2030, 0, 1))
  const fetcher = vi.fn(async (url: string) => new Response(Uint8Array.from(url.includes('gem-bc') ? gem : cams)))
  vi.stubGlobal('fetch', fetcher)
  const air = await loadCamsReplay()
  expect(air.replay).toBe(true)
  expect(air.available).toEqual(['pm25'])
  expect(smokeFrame(air, BC_REPLAY_TIME, 'dust')).toBeNull()
  const wind = await loadBcReplay()
  expect(air.times).toEqual(wind.times)
  expect(air.times).toHaveLength(72)
  expect(air.times[24]).toBe(BC_REPLAY_TIME)
  expect(air.frames.every((frame) => frame.drawable && frame.count === 63)).toBe(true)
  expect(air.frames[24].grid).toEqual(wind.grid)
  expect(air.frames[24].grid).toMatchObject(BC_REPLAY_BOUNDS)
  expect(air.frames[24].values[31]).toBeCloseTo(1.1)
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(fetcher.mock.calls.every(([url]) => !url.includes('open-meteo.com'))).toBe(true)
  function Probe({ time }: { time: number | null }) {
    const { status, legend, frame, refresh } = useSmokeForecast({
      map: null,
      hour: BC_REPLAY_TIME,
      enabled: true,
      replay: true,
      field: 'aod',
      time,
      grid: null,
    })
    return createElement(
      'button',
      {
        'data-field': frame?.field,
        'data-time': frame?.time,
        'data-state': status.state,
        'data-label': legend?.label,
        onClick: refresh,
      },
      status.message,
    )
  }
  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(createElement(Probe, { time: null }))
  })
  const button = () => tree.root.findByType('button')
  expect(button().props['data-time']).toBe(BC_REPLAY_TIME)
  expect(button().props['data-field']).toBe('pm25')
  expect(button().props['data-label']).toMatch(/replay/i)
  expect(button().children[0]).toMatch(/replay.*29 Dec 2026/i)
  await act(async () => {
    tree.update(createElement(Probe, { time: BC_REPLAY_TIME + HOUR }))
  })
  expect(button().props['data-time']).toBe(BC_REPLAY_TIME + HOUR)
  await act(async () => {
    tree.update(createElement(Probe, { time: Date.now() }))
  })
  expect(button().props['data-state']).toBe('empty')
  expect(button().props['data-time']).toBeUndefined()
  expect(fetcher).toHaveBeenCalledTimes(2)
  fetcher.mockResolvedValueOnce(new Response('', { status: 404 }))
  await act(async () => {
    button().props.onClick()
  })
  expect(button().props['data-state']).toBe('error')
  expect(button().children[0]).toMatch(/replay is unavailable/)
  expect(fetcher).toHaveBeenCalledTimes(3)
  expect(fetcher.mock.calls[2][0]).toContain('cams-bc-20261229')
  act(() => tree.unmount())
})
