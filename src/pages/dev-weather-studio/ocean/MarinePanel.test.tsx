import type { Map as MapLibre } from 'maplibre-gl'
import { act, create } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { HOUR } from '../time'
import { loadMarine, parseMarine } from './MarineData'
import { MarinePanel } from './MarinePanel'

// First three hours of the Open-Meteo Marine response at 50°N, 131°W,
// 29 Dec 2026 20:27 UTC. CC BY 4.0. Provider credits in MarinePanel.
const point = { lat: 50, lng: -131 }
const now = Date.UTC(2026, 11, 29, 20, 27)
function sample() {
  return {
    latitude: 50,
    longitude: -131,
    hourly_units: {
      time: 'unixtime',
      wave_height: 'm',
      wave_direction: '°',
      wave_period: 's',
      swell_wave_height: 'm',
      swell_wave_direction: '°',
      swell_wave_period: 's',
      wind_wave_height: 'm',
      wind_wave_direction: '°',
      wind_wave_period: 's',
      ocean_current_velocity: 'km/h',
      ocean_current_direction: '°',
      sea_surface_temperature: '°C',
    },
    hourly: {
      time: [1798574400, 1798578000, 1798581600],
      wave_height: [5.68, 6.1, 6.14],
      wave_direction: [155, 148, 148],
      wave_period: [9.25, 9.3, 9.5],
      swell_wave_height: [2.3, 2.16, 2.38],
      swell_wave_direction: [199, 201, 197],
      swell_wave_period: [8.95, 9.15, 9.3],
      wind_wave_height: [4.74, 5.34, 5.24],
      wind_wave_direction: [131, 131, 130],
      wind_wave_period: [7.25, 7.6, 7.9],
      ocean_current_velocity: [2.6, 2.8, 2.8],
      ocean_current_direction: [304, 315, 325],
      sea_surface_temperature: [8.9, 8.9, 8.9],
    },
  }
}

let view: ReturnType<typeof create>
afterEach(() => {
  act(() => view?.unmount())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('keeps metric values and UTC timestamps and distinguishes missing data from calm water', () => {
  const data = sample()
  const hourly = { ...data.hourly, wave_height: [5.68, null, 0], ocean_current_direction: [304, null, 0] }
  const parsed = parseMarine({ ...data, hourly }, point, now)
  expect(parsed.times[0]).toBe(Date.UTC(2026, 11, 29, 20))
  expect(parsed.values.wave_height).toEqual([5.68, NaN, 0])
  expect(parsed.values.ocean_current_direction).toEqual([304, NaN, 0])
  expect(parsed.values.wind_wave_period[2]).toBe(7.9)
  expect(parsed.values.swell_wave_direction[1]).toBe(201)
  expect(parsed.values.wave_direction[0]).toBe(155)
  expect(parsed.values.sea_surface_temperature[0]).toBe(8.9)
  expect(() => parseMarine({ ...data, hourly: { ...hourly, wave_height: [null, null, null] } }, point, now)).toThrow(
    /open water/,
  )
})

it('rejects wrong units, missing hours, mismatched series lengths and expired forecasts', () => {
  const data = sample()
  expect(() => parseMarine(data, point, now + 3 * HOUR)).toThrow(/out of date/)
  data.hourly_units.wave_height = 'ft'
  expect(() => parseMarine(data, point, now)).toThrow(/unexpected/)
  data.hourly_units.wave_height = 'm'
  data.hourly.wave_height.pop()
  expect(() => parseMarine(data, point, now)).toThrow(/unexpected/)
  data.hourly.wave_height.push(6.14)
  data.hourly.time[1] = data.hourly.time[2]
  expect(() => parseMarine(data, point, now)).toThrow(/unexpected/)
})

it('wraps Pacific longitudes and caches only the same point within its UTC hour', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 29, 20, 59))
  const fetcher = vi.fn(async () => Response.json(sample()))
  vi.stubGlobal('fetch', fetcher)
  const controller = new AbortController()
  const run = await loadMarine({ lat: 50, lng: -491 }, controller.signal)
  expect(fetcher).toHaveBeenCalledWith(
    expect.stringContaining('latitude=50.0000&longitude=-131.0000'),
    expect.anything(),
  )
  expect(await loadMarine(point, controller.signal)).toBe(run)
  expect(fetcher).toHaveBeenCalledTimes(1)
  clock.mockReturnValue(Date.UTC(2026, 11, 29, 21))
  const next = await loadMarine(point, controller.signal)
  expect(next.current).toBe(1)
  expect(fetcher).toHaveBeenCalledTimes(2)
  controller.abort()
  await expect(loadMarine(point, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
})

function button(text: string) {
  return view.root
    .findAllByType('button')
    .find((node) => node.children.some((c) => typeof c === 'string' && c.includes(text)))!
}

it('samples only on request, keeps its own hour and clears the table when another point fails', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(now)
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json(sample()))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetcher)
  const getCenter = vi.fn().mockReturnValue({ lat: 50.01, lng: -131.02 })
  const map = { getCenter } as unknown as MapLibre
  act(() => {
    view = create(<MarinePanel map={map} time={Date.UTC(2024, 10, 19)} />)
  })
  expect(getCenter).not.toHaveBeenCalled()
  expect(fetcher).not.toHaveBeenCalled()
  await act(async () => {
    await button('Sample centre').props.onClick()
  })
  expect(fetcher.mock.calls[0][0]).toContain('forecast_hours=48&cell_selection=sea')
  expect(button('Match map hour')).toBeUndefined()
  const slider = () => view.root.findByType('input').props
  expect(slider()['aria-valuetext']).toContain('20:00 UTC · 5.68 m')
  expect(view.root.findAllByType('td').map((node) => node.children.join(''))).toContain('SE 155°')
  expect(view.root.findAllByType('dd').map((node) => node.children.join(''))).toContain('2.6 km/h to NW 304°')
  act(() => button('Peak').props.onClick())
  expect(slider().value).toBe(2)
  getCenter.mockReturnValue({ lat: 53.9166, lng: -122.753 })
  act(() => view.update(<MarinePanel map={map} time={Date.UTC(2026, 11, 29, 21)} />))
  expect(slider().value).toBe(2)
  act(() => button('Match map hour').props.onClick())
  expect(slider().value).toBe(1)
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(getCenter).toHaveBeenCalledTimes(1)
  await act(async () => {
    await button('Sample centre').props.onClick()
  })
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(view.root.findAllByType('table')).toHaveLength(0)
  expect(JSON.stringify(view.toJSON())).toContain('HTTP 503')
})

it('cancels an in-flight marine request on panel close', () => {
  const fetcher = vi.fn(() => new Promise(() => {}))
  vi.stubGlobal('fetch', fetcher)
  const map = { getCenter: () => ({ lat: 10, lng: -155 }) } as unknown as MapLibre
  act(() => {
    view = create(<MarinePanel map={map} time={null} />)
  })
  act(() => {
    void button('Sample centre').props.onClick()
  })
  const signal = vi.mocked(fetch).mock.calls[0][1]?.signal
  expect(signal?.aborted).toBe(false)
  act(() => view.unmount())
  expect(signal?.aborted).toBe(true)
})
