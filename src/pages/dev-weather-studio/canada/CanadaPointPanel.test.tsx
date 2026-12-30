import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HOUR } from '../time'
import { CanadaPointPanel } from './CanadaPointPanel'
import { readRelay } from './cityForecasts'
import { observationHour, readObservations } from '@/lib/weather/observations'
import { loadCity, loadStation, reportBounds } from './reports'

const point = { lat: 53.9166, lng: -122.753 }
const now = Date.UTC(2026, 11, 29, 20, 40)
const hour = '2026-12-29T20:00:00Z'
const signal = () => new AbortController().signal
const feature = (properties: Record<string, unknown>, coordinates = [-122.75, 53.92]) => ({
  geometry: { coordinates },
  properties,
})
const station = (values: Record<string, unknown>, coordinates = [-122.677, 53.884, 685]) =>
  feature({ 'stn_nam-value': 'Prince George A', 'date_tm-value': hour, ...values }, coordinates)
const city = {
  name: { en: 'Prince George' },
  lastUpdated: hour,
  forecastGroup: {
    forecasts: [{ period: { textForecastName: { en: 'Today' } }, textSummary: { en: 'Cloudy. High plus 3.' } }],
  },
}
// Esri Canada relay, first two periods returned for Prince George on 29 Dec 2026.
const relay = {
  Station_Name: 'Prince George',
  Updated: 1798533113000,
  Forecast: '<b>Tuesday:</b> A mix of sun and cloud. High plus 3.<br><b>Tuesday night:</b> Mainly cloudy. Low minus 3.',
}
let view: ReturnType<typeof create> | undefined
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
})
afterEach(() => {
  act(() => view?.unmount())
  view = undefined
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('merges only records for the requested hour and preserves zero readings', () => {
  expect(observationHour(Date.UTC(2026, 11, 30, 0, 19))).toBe('2026-12-29T23:00:00Z')
  expect(observationHour(Date.UTC(2026, 11, 30, 0, 20))).toBe('2026-12-30T00:00:00Z')
  const rows = readObservations(
    {
      features: [
        station({ air_temp: 0, mslp: 993.2 }),
        station({ air_temp: 4, 'date_tm-value': '2026-12-29T19:00:00Z' }),
        station({ rel_hum: 82, pcpn_amt_pst1hr: 0 }),
        station({ air_temp: null }, [-122.75, 53.92]),
      ],
    },
    hour,
  )
  expect(rows).toHaveLength(1)
  expect(rows[0].values).toEqual({ temperature: 0, pressure: 993.2, humidity: 82, precipitation: 0 })
})

it('limits requests to western Canada and rejects distant corners or truncated collections', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ features: [station({ air_temp: 1 }, [-121.4, 54.7])] }))
    .mockResolvedValueOnce(Response.json({ features: [station({ air_temp: 1 })], numberMatched: 501 }))
  vi.stubGlobal('fetch', fetcher)
  expect(() => reportBounds({ lat: 45, lng: -75 })).toThrow(/western Canada/)
  await expect(loadCity({ lat: 45, lng: -75 }, signal())).rejects.toThrow(/western Canada/)
  expect(fetcher).not.toHaveBeenCalled()
  await expect(loadStation(point, signal())).rejects.toThrow(/No nearby/)
  await expect(loadStation(point, signal())).rejects.toThrow(/Incomplete/)
  expect(fetcher).toHaveBeenCalledTimes(2)
  const url = new URL(fetcher.mock.calls[0][0])
  expect(url.searchParams.get('datetime')).toBe(hour)
  expect(url.searchParams.get('limit')).toBe('500')
  expect(url.searchParams.get('bbox')).toBe(reportBounds(point).join(','))
})

it('uses the nearest dated ECCC forecast without a relay request when a direct forecast is available', async () => {
  const fetcher = vi.fn(async () =>
    Response.json({
      features: [
        feature({ ...city, name: { en: 'Too far' } }, [-121, 54.1]),
        feature({ ...city, name: { en: 'Too old' }, lastUpdated: '2026-12-23T19:00:00Z' }, [-122.753, 53.9166]),
        feature(city),
      ],
    }),
  )
  vi.stubGlobal('fetch', fetcher)
  const report = await loadCity(point, signal())
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(report.relay).toBe(false)
  expect(report.distance).toBeCloseTo(0.43, 1)
  expect(report.place.name).toBe('Prince George')
  expect(report.place.periods).toEqual([{ name: 'Today', summary: 'Cloudy. High plus 3.' }])
})

it('rejects undated, future or expired relay forecasts and never renders arbitrary markup', async () => {
  const text = '<b>Today:</b><img src="unsafe"><br><b>Tonight:</b> Clear.'
  expect(readRelay({ features: [feature({ ...relay, Forecast: text })] })[0].periods).toEqual([
    { name: 'Tonight', summary: 'Clear.' },
  ])
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(
      Response.json({
        features: [undefined, now + HOUR, now - 24 * HOUR].map((Updated) => feature({ ...relay, Updated })),
      }),
    )
  vi.stubGlobal('fetch', fetcher)
  await expect(loadCity(point, signal())).rejects.toThrow(/No recent/)
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('loads only on request and marks the relay separately from the station, including age and expiry', async () => {
  const fetcher = vi.fn(async (url: string) => {
    if (url.includes('citypageweather')) return new Response(null, { status: 503 })
    if (url.includes('swob-realtime'))
      return Response.json({ features: [station({ air_temp: 0, 'data_pvdr-value': 'MSC' })] })
    return Response.json({ features: [feature(relay)] })
  })
  vi.stubGlobal('fetch', fetcher)
  const screen = () => JSON.stringify(view!.toJSON())
  act(() => {
    view = create(<CanadaPointPanel point={point} />)
  })
  expect(fetcher).not.toHaveBeenCalled()
  await act(async () => {
    view!.root.findByType('button').props.onClick()
  })
  expect(fetcher).toHaveBeenCalledTimes(3)
  expect(screen()).toContain('Prince George A')
  expect(screen()).toContain('0°C')
  expect(screen()).toContain('Esri Canada relay')
  expect(screen()).toContain('08:31 UTC')
  expect(screen()).toContain('Over 12 hours old')
  expect(screen()).toContain('A mix of sun and cloud')
  act(() => {
    vi.advanceTimersByTime(2 * HOUR)
  })
  expect(screen()).not.toContain('Prince George A')
  expect(screen()).toContain('Station report expired')
  expect(fetcher).toHaveBeenCalledTimes(3)
  act(() => view!.update(<CanadaPointPanel point={{ lat: 49, lng: -123 }} />))
  expect(screen()).not.toContain('A mix of sun and cloud')
  expect(fetcher).toHaveBeenCalledTimes(3)
})

it('preserves a successful city lookup when SWOB is unavailable and clears it on a failed reload', async () => {
  let offline = false
  const fetcher = vi.fn(async (url: string) =>
    !offline && url.includes('citypageweather')
      ? Response.json({ features: [feature(city)] })
      : new Response(null, { status: 503 }),
  )
  vi.stubGlobal('fetch', fetcher)
  act(() => {
    view = create(<CanadaPointPanel point={point} />)
  })
  await act(async () => {
    view!.root.findByType('button').props.onClick()
  })
  expect(JSON.stringify(view!.toJSON())).toContain('ECCC station reports unavailable (HTTP 503)')
  expect(JSON.stringify(view!.toJSON())).toContain('Cloudy. High plus 3.')
  offline = true
  await act(async () => {
    view!.root.findByType('button').props.onClick()
  })
  expect(JSON.stringify(view!.toJSON())).not.toContain('Cloudy. High plus 3.')
  expect(JSON.stringify(view!.toJSON())).toContain('City forecasts unavailable (HTTP 503)')
  expect(fetcher).toHaveBeenCalledTimes(5)
})

it('aborts both primary requests on a point change without starting a relay lookup', async () => {
  const fetcher = vi.fn(
    (_url: string, { signal }: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
  )
  vi.stubGlobal('fetch', fetcher)
  act(() => {
    view = create(<CanadaPointPanel point={point} />)
  })
  act(() => view!.root.findByType('button').props.onClick())
  await act(async () => view!.update(<CanadaPointPanel point={{ lat: 49, lng: -123 }} />))
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(fetcher.mock.calls.every(([, init]) => init.signal.aborted)).toBe(true)
})
