import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { AQHI_NO_DATA_COLOR, getAqhiPlusColor } from '@/maps/aqmap/lib/aqhiScale'
import History from './History'
import { useAirStations } from './index'
import { stationFeatures } from './layer'
import {
  hasPair,
  isStale,
  loadHistory,
  loadStations,
  parseStations,
  STATION_FEED,
  STATION_SNAPSHOT,
  utc,
} from './stations'

const row = {
  EMS_ID: '00012',
  STATION_NAME: 'PG test station',
  LATITUDE: '53.9',
  LONGITUDE: '-122.8',
  STATUS: 'ON',
  DATE_PST: '2026-07-01 17:00',
  PM25: '0',
  PM25_UNIT: 'ug/m3',
  PM25_24: '2.7',
  WSPD_SCLR: '2.5',
  WSPD_UNIT: 'm/s',
  WDIR_VEC: '270',
  WDIR_UNIT: 'Deg.',
}
const hour = Date.UTC(2026, 6, 2, 1)
const csv = [Object.keys(row).join(','), Object.values(row).join(',')].join('\r\n')
const body = (records: unknown[]) => `<br><b>Notice</b> …\n${JSON.stringify(records)}`

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('BC station observations', () => {
  it('uses fixed PST in summer, leaves EMS codes intact and normalizes mixed wind units', () => {
    const result = parseStations(
      body([row, { ...row, EMS_ID: 'B2', STATION_NAME: 'Station B', WSPD_UNIT: 'km/h' }, { SERIAL_CODE: null }]),
    )
    expect(result.stations).toHaveLength(2)
    expect(result.stations[0]).toMatchObject({
      id: '00012',
      speedKmh: 9,
      from: 270,
      pm25: 0,
      pm25Day: 2.7,
      observed: hour,
    })
    expect(result.stations[1].speedKmh).toBe(2.5)
    expect(result.stations.every(hasPair)).toBe(true)
    expect(result.asOf).toBe(hour)
    expect(utc(result.asOf)).toContain('01:00 UTC')
    const features = stationFeatures(result.stations, false, hour)
    expect(features.features[0].properties).toMatchObject({ color: getAqhiPlusColor(0), to: 90, stale: false })
  })

  it('keeps missing measurements missing and shows no downwind arrow for calm air', () => {
    const { stations } = parseStations(
      body([
        { ...row, PM25: ' ', WSPD_SCLR: '0' },
        { ...row, EMS_ID: '2', PM25_UNIT: 'ppb', WDIR_VEC: '405', WSPD_UNIT: '?', DATE_PST: '2026-02-30 01:00' },
      ]),
    )
    expect(stations[0]).toMatchObject({ pm25: null, speedKmh: 0, pm25Day: 2.7 })
    expect(stations[1]).toMatchObject({ pm25: null, speedKmh: null, from: null, observed: null })
    expect(stations.some(hasPair)).toBe(false)
    const features = stationFeatures(stations, false, hour)
    expect(features.features[0].properties).toEqual({ id: '00012', color: AQHI_NO_DATA_COLOR, stale: false })
    expect(features.features[1].properties).toMatchObject({ stale: true })
  })

  it('deduplicates by latest valid hour and excludes missing coordinates and inactive sites', () => {
    const { stations } = parseStations(
      body([
        { ...row, PM25: '3', DATE_PST: '2026-07-01 16:00' },
        { ...row, EMS_ID: 'other', LONGITUDE: '' },
        { ...row, EMS_ID: 'off', STATUS: 'OFF' },
        row,
        { ...row, DATE_PST: '', PM25: '12' },
      ]),
    )
    expect(stations).toHaveLength(1)
    expect(stations[0].pm25).toBe(0)
    expect(() => parseStations(body([{ EMS_ID: '1', PM: '10' }]))).toThrow(/required fields/)
  })

  it('flags age independently of the model clock and always marks a fallback as archived', () => {
    expect(isStale(hour, hour + 3 * 3_600_000)).toBe(false)
    expect(isStale(hour, hour + 3 * 3_600_000 + 1)).toBe(true)
    expect(isStale(hour, hour - 1)).toBe(true)
    const { stations } = parseStations(csv, true)
    expect(stationFeatures(stations, true, hour).features[0].properties?.stale).toBe(true)
  })

  it('loads the existing same-origin station snapshot after a malformed provincial response', async () => {
    const get = vi.fn().mockResolvedValueOnce(new Response('maintenance')).mockResolvedValueOnce(new Response(csv))
    vi.stubGlobal('fetch', get)
    const result = await loadStations(new AbortController().signal)
    expect(result).toMatchObject({ snapshot: true, asOf: hour })
    expect(get.mock.calls.map(([url]) => url)).toEqual([STATION_FEED, STATION_SNAPSHOT])
  })

  it('never fetches fallback data for an aborted request', async () => {
    const controller = new AbortController()
    controller.abort()
    const get = vi.fn().mockRejectedValue(controller.signal.reason)
    vi.stubGlobal('fetch', get)
    await expect(loadStations(controller.signal)).rejects.toThrow()
    expect(get).not.toHaveBeenCalled()
  })

  it('discards a late response after refresh and labels even a recent fallback as archived', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(hour)
    let finish!: (response: Response) => void
    const delayed = new Promise<Response>((resolve) => {
      finish = resolve
    })
    const get = vi
      .fn()
      .mockReturnValueOnce(delayed)
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(new Response(csv))
    vi.stubGlobal('fetch', get)
    function Probe() {
      const { status, refresh } = useAirStations({ map: null, enabled: true, time: null })
      return createElement('button', { onClick: refresh, 'data-state': status.state }, status.message)
    }
    let tree!: ReactTestRenderer
    await act(async () => {
      tree = create(createElement(Probe))
    })
    const button = () => tree.root.findByType('button')
    expect(button().props['data-state']).toBe('loading')
    await act(async () => {
      button().props.onClick()
    })
    expect(get.mock.calls[0][1].signal.aborted).toBe(true)
    expect(button().props['data-state']).toBe('stale')
    expect(button().children[0]).toContain('archived')
    await act(async () => {
      finish(new Response(body([row])))
    })
    expect(button().children[0]).toContain('archived')
    act(() => {
      tree.unmount()
    })
  })

  it('requests only a validated EMS ID, preserving missing hours for a 24 h trace', async () => {
    const response = body([
      row,
      { ...row, DATE_PST: '2026-07-01 15:00', PM25: '4.4' },
      { ...row, DATE_PST: '2026-07-01 16:00', PM25: '9.1', EMS_ID: '999' },
    ])
    const get = vi.fn().mockResolvedValue(new Response(response))
    vi.stubGlobal('fetch', get)
    const { signal } = new AbortController()
    await expect(loadHistory('../', signal)).rejects.toThrow(/identifier/)
    expect(get).not.toHaveBeenCalled()
    const points = await loadHistory(row.EMS_ID, signal)
    expect(points).toHaveLength(24)
    expect(points.slice(-3)).toEqual([
      { x: hour - 2 * 3_600_000, pm25: 4.4 },
      { x: hour - 3_600_000, pm25: null },
      { x: hour, pm25: 0 },
    ])
    expect(new URL(get.mock.calls[0][0]).searchParams.get('source')).toContain('/Hourly_Raw_Air_Data/Station/00012.csv')
  })

  it('exposes the history and coincident CAMS values to screen readers with gaps preserved', async () => {
    const station = parseStations(body([row])).stations[0]
    const grid = { width: 2, height: 2, north: 54, south: 53, west: -123, east: -122 }
    const frame = {
      field: 'pm25' as const,
      time: hour,
      grid,
      values: Float32Array.of(5, 5, 5, 5),
      count: 4,
      drawable: true,
    }
    const fetcher = vi.fn().mockResolvedValue(new Response(body([row])))
    vi.stubGlobal('fetch', fetcher)
    let tree!: ReactTestRenderer
    await act(async () => {
      tree = create(
        createElement(History, {
          station,
          smoke: { times: [hour], frames: [frame], available: ['pm25'], replay: true },
        }),
      )
    })
    const table = tree.root.findByType('table')
    const headers = table.findByType('thead').findAllByType('th')
    expect(headers.map((cell) => cell.children[0])).toEqual(['Hour ending', 'Observed', 'CAMS replay'])
    const hours = table.findByType('tbody').findAllByType('tr')
    expect(hours).toHaveLength(24)
    expect(hours[22].findAllByType('td').map((cell) => cell.children[0])).toEqual(['No reading', 'No match'])
    expect(hours[23].findByType('th').children[0]).toEqual(utc(hour))
    expect(hours[23].findAllByType('td').map((cell) => cell.children[0])).toEqual(['0.0', '5.0'])
    act(() => tree.unmount())
  })

  it('does no work when disabled and ages observations on wall time regardless of playback', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(hour)
    const get = vi.fn().mockImplementation(async () => new Response(body([row])))
    vi.stubGlobal('fetch', get)
    function Probe({ enabled, time }: { enabled: boolean; time: number | null }) {
      const { status } = useAirStations({ map: null, enabled, time })
      return createElement('output', { 'data-state': status.state }, status.message)
    }
    let tree!: ReactTestRenderer
    const state = () => tree.root.findByType('output').props['data-state']
    act(() => {
      tree = create(createElement(Probe, { enabled: false, time: null }))
    })
    expect(state()).toBe('idle')
    expect(get).not.toHaveBeenCalled()
    await act(async () => {
      tree.update(createElement(Probe, { enabled: true, time: 0 }))
    })
    expect(state()).toBe('ready')
    act(() => {
      tree.update(createElement(Probe, { enabled: true, time: hour + 24 * 3_600_000 }))
    })
    expect(state()).toBe('ready')
    act(() => {
      vi.advanceTimersByTime(3 * 3_600_000 + 1)
    })
    expect(state()).toBe('stale')
    expect(get).toHaveBeenCalledTimes(1)
    act(() => {
      tree.update(createElement(Probe, { enabled: false, time: null }))
    })
    expect(state()).toBe('idle')
    expect(get.mock.calls[0][1].signal.aborted).toBe(true)
    act(() => {
      tree.unmount()
    })
  })
})
