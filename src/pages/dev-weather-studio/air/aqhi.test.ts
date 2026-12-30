import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AqhiSection } from './AqhiSection'
import { AQHI_CSV, nearestArea, parseAqhi } from './aqhi'
import type { AirStation } from './stations'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

const time = Date.UTC(2026, 11, 29, 20)
const row = {
  AQHI_AREA: 'Prince George',
  LATITUDE: '53.91472',
  LONGITUDE: '-122.74194',
  DATE_PST: '2026-12-29 12:00',
  DATE_LOCAL: '2026-12-29 13:00',
  VALUE: '4',
  VALUE_CHAR: '4',
  AQHICURRENT_Text1: 'Moderate Risk',
  FIRST_FORECAST_LABEL: 'Today',
  FIRST_FORECAST_CHAR: '2',
  FIRST_FORECAST_Text1: 'Low Risk',
  SECOND_FORECAST_LABEL: 'Tonight',
  SECOND_FORECAST_CHAR: '10+',
  SECOND_FORECAST: '11',
  THIRD_FORECAST_LABEL: 'Tomorrow',
  THIRD_FORECAST_CHAR: '',
  FOURTH_FORECAST_LABEL: 'Tomorrow Night',
  FOURTH_FORECAST_CHAR: '3',
  URL: 'https://www.env.gov.bc.ca/epd/bcairquality/data/aqhi.html?id=AQHI-PRINCE_GEORGE',
}
const station: AirStation = {
  id: '0450307',
  name: 'Prince George Plaza 400',
  lat: 53.91472,
  lng: -122.74194,
  observed: time,
  pm25: 31.8,
  pm25Day: 7,
  speedKmh: 3,
  from: 80,
}
const body = (rows: unknown[]) => '<b>Deprecated</b> CSV parser notice<br/>' + JSON.stringify(rows)
const data = body([
  row,
  { ...row, AQHI_AREA: 'Smithers', LATITUDE: '54.78', LONGITUDE: '-127.17' },
  { ...row, DATE_PST: '2026-12-28 16:00', VALUE_CHAR: '8' },
  { AQHI_AREA: null },
])

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('BC area AQHI', () => {
  it('keeps published area values, relative labels and risk text separate from station readings', () => {
    const areas = parseAqhi(data)
    expect(areas).toHaveLength(2)
    const area = areas[0]
    expect(area).toMatchObject({
      name: 'Prince George',
      observed: time,
      url: row.URL,
      index: { value: 4, display: '4', risk: 'Moderate Risk' },
    })
    expect(area.periods).toMatchObject([
      { label: 'Today', display: '2', risk: 'Low Risk' },
      { label: 'Tonight', display: '10+', value: 11 },
      { label: 'Tomorrow', display: '', value: null },
      { label: 'Tomorrow Night', display: '3' },
    ])
    expect(nearestArea(areas, station)).toEqual({ area, km: 0 })
    expect(nearestArea(areas, { lat: 54.78, lng: -127.16 })?.area.name).toBe('Smithers')
    expect(nearestArea(areas)).toBeUndefined()
  })

  it('does not guess missing dates, periods, scores or links', () => {
    const [area] = parseAqhi(
      body([
        {
          ...row,
          DATE_PST: 'invalid',
          FIRST_FORECAST_LABEL: '',
          SECOND_FORECAST_LABEL: 'Wednesday',
          VALUE_CHAR: '',
          VALUE: '',
          URL: 'https://invalid.example/',
        },
      ]),
    )
    expect(area.observed).toBeNull()
    expect(area.index).toEqual({ value: null, display: '', risk: '' })
    expect(area.periods[0].label).toBe('Wednesday')
    expect(area.url).toBe(AQHI_CSV)
    expect(() => parseAqhi(body([{ ...row, LATITUDE: '' }]))).toThrow(/No BC AQHI/)
    expect(() => parseAqhi('service unavailable')).toThrow(/required fields/)
  })

  it('requests only on expansion, switches areas locally and clears a failed refresh', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(time)
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(data))
      .mockResolvedValueOnce(new Response('', { status: 503 }))
    vi.stubGlobal('fetch', fetcher)
    let tree!: ReactTestRenderer
    act(() => {
      tree = create(createElement(AqhiSection, { station }))
    })
    const button = (i: number) => tree.root.findAllByType('button')[i]
    const heading = () => tree.root.findByType('article').props['aria-label']
    expect(fetcher).not.toHaveBeenCalled()
    await act(async () => button(0).props.onClick())
    expect(new URL(fetcher.mock.calls[0][0]).searchParams.get('source')).toBe(AQHI_CSV)
    expect(heading()).toBe('Prince George area AQHI')
    expect(JSON.stringify(tree.toJSON())).toContain('Moderate Risk')
    act(() => tree.root.findByType('select').props.onChange({ target: { value: 'Smithers' } }))
    expect(heading()).toBe('Smithers area AQHI')
    act(() => {
      vi.advanceTimersByTime(4 * 3600000)
    })
    expect(JSON.stringify(tree.toJSON())).toContain('Stale')
    expect(fetcher).toHaveBeenCalledTimes(1)
    await act(async () => button(1).props.onClick())
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true)
    expect(tree.root.findAllByType('article')).toHaveLength(0)
    expect(JSON.stringify(tree.toJSON())).toContain('AQHI is unavailable')
    act(() => tree.unmount())
    expect(fetcher.mock.calls[1][1].signal.aborted).toBe(true)
  })
})
