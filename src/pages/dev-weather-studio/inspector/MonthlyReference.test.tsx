import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CollapsibleSection } from '@/components/ui/map-panels'
import { MonthlyReference } from './MonthlyReference'
import { PointInspector } from './PointInspector'
import { climateUrl, readMonthlyClimate, surfaceReference } from './monthlyClimate'
import { readPointForecast } from './pointForecast'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

const point = { lat: 53.9166, lng: -122.753, label: 'Prince George' }
const sample = {
  header: {
    sources: ['MERRA2', 'POWER'],
    range: '30-year Meteorological and Solar Monthly & Annual Climatologies (January 1991 - December 2020)',
    fill_value: -777,
    time_standard: 'UTC',
  },
  properties: {
    parameter: {
      T2M: { JAN: -10.17, FEB: 0, MAR: -999, APR: null, DEC: -9.28, ANN: 2.76 },
      T2M_MIN: { JAN: -41.79, FEB: -777 },
      T2M_MAX: { JAN: 3.41 },
      RH2M: { JAN: 98.57 },
      WS10M: { JAN: 2.02, FEB: 0 },
    },
  },
  parameters: {
    T2M: { units: 'C' },
    T2M_MIN: { units: 'C' },
    T2M_MAX: { units: 'C' },
    RH2M: { units: '%' },
    WS10M: { units: 'm/s' },
  },
}
const series = readPointForecast(
  {
    hourly_units: { temperature_2m: '°C', relative_humidity_2m: '%', wind_speed_10m: 'km/h' },
    hourly: {
      time: [Date.UTC(2026, 0, 31, 23) / 1000, Date.UTC(2026, 1, 1) / 1000],
      temperature_2m: [-12, -11],
      relative_humidity_2m: [79, 84],
      wind_speed_10m: [12, 13],
    },
  },
  'best_match',
).primary

describe('monthly climate reference', () => {
  let view: ReactTestRenderer
  const toggle = () =>
    act(() =>
      view.root.findByType(CollapsibleSection).props.onOpenChange(!view.root.findByType(CollapsibleSection).props.open),
    )
  const advance = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(20)
    })
  afterEach(() => {
    act(() => view?.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('sends only rounded coordinates with an explicit UTC reference period', () => {
    const url = new URL(climateUrl(point))
    expect(url.origin).toBe('https://power.larc.nasa.gov')
    expect(url.searchParams.get('parameters')).toBe('T2M,T2M_MAX,T2M_MIN,RH2M,WS10M')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      longitude: '-122.75',
      latitude: '53.92',
      start: '1991',
      end: '2020',
      'time-standard': 'UTC',
    })
    expect(url.toString()).not.toContain('Prince')
    expect(() => climateUrl({ lat: 91, lng: 0 })).toThrow()
  })

  it('converts m/s, keeps zero values and excludes missing fields and annual summaries', () => {
    const months = readMonthlyClimate(sample)
    expect(months).toHaveLength(12)
    expect(months[0]).toMatchObject({ temperature: -10.17, minimum: -41.79, maximum: 3.41, humidity: 98.57 })
    expect(months[0].wind).toBeCloseTo(7.272)
    expect(months[1]).toMatchObject({ temperature: 0, minimum: NaN, wind: 0 })
    for (const month of months.slice(2, 11)) expect(month.temperature).toBeNaN()
    expect(months[11].temperature).toBe(-9.28)
    expect(
      readMonthlyClimate({ ...sample, parameters: { ...sample.parameters, WS10M: { units: 'km/h' } } })[0].wind,
    ).toBeNaN()
    for (const header of [
      { range: 'January 1981 - December 2010' },
      { time_standard: 'LST' },
      { sources: ['other'] },
    ]) {
      expect(() => readMonthlyClimate({ ...sample, header: { ...sample.header, ...header } })).toThrow()
    }
    expect(() => readMonthlyClimate({ ...sample, properties: { parameter: { T2M: { JAN: -777, ANN: 1 } } } })).toThrow()
  })

  it('compares each measure only at its corresponding height', () => {
    expect(surfaceReference(series, 0)).toMatchObject({ temperature: -12, humidity: 79, wind: 12 })
    const upper = { ...series, kind: 'grid' as const, level: 500 as const }
    expect(surfaceReference(upper, 0)).toMatchObject({ temperature: -12, humidity: 79, wind: NaN })
    expect(surfaceReference({ ...upper, model: 'gfs_native' }, 0)).toMatchObject({
      temperature: NaN,
      humidity: NaN,
      wind: NaN,
    })
    expect(surfaceReference({ ...upper, model: 'hrdps_replay' }, 0)).toMatchObject({
      temperature: -12,
      humidity: NaN,
      wind: NaN,
    })
  })

  it('opts in per point, aborts on collapse or hide, and never exposes obsolete data', async () => {
    vi.useFakeTimers()
    const fetch = vi.fn().mockImplementation(() => new Promise(() => {}))
    vi.stubGlobal('fetch', fetch)
    const props = {
      point,
      run: null,
      frameIndex: 0,
      level: 'surface' as const,
      accumulationHours: 1,
      onFrameChange: vi.fn(),
    }
    act(() => {
      view = create(<PointInspector {...props} />)
    })
    await advance()
    expect(fetch).not.toHaveBeenCalled()
    toggle()
    await advance()
    expect(fetch).toHaveBeenCalledTimes(1)
    toggle()
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true)
    toggle()
    await advance()
    act(() => view.update(<PointInspector {...props} point={{ lat: 36, lng: -74 }} />))
    await advance()
    expect(fetch.mock.calls[1][1].signal.aborted).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
    toggle()
    await advance()
    act(() => view.update(<PointInspector {...props} active={false} />))
    expect(fetch.mock.calls[2][1].signal.aborted).toBe(true)
    expect(view.toJSON()).toBeNull()
  })

  it('tracks the UTC forecast month, converts units, and suppresses unrelated comparisons without reloading', async () => {
    vi.useFakeTimers()
    const fetch = vi.fn().mockResolvedValue(Response.json(sample))
    vi.stubGlobal('fetch', fetch)
    const props = { point, series, label: 'Primary', units: 'metric' as const, index: 0 }
    act(() => {
      view = create(<MonthlyReference {...props} />)
    })
    toggle()
    await advance()
    const cells = () => view.root.findAllByType('td').map((cell) => cell.children.join(''))
    expect(cells()).toEqual(['-10.2°C', '-12°C', '99%', '79%', '7 km/h', '12 km/h'])
    act(() => view.update(<MonthlyReference {...props} index={1} units="imperial" />))
    expect(cells()).toEqual(['32°F', '12.2°F', '—', '84%', '0 mph', '8 mph'])
    act(() => view.root.findByType('select').props.onChange({ target: { value: '0' } }))
    expect(cells()).toEqual(['13.7°F', '99%', '5 mph'])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps an unavailable response isolated until a manual retry', async () => {
    vi.useFakeTimers()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({}, { status: 503 }))
      .mockResolvedValueOnce(Response.json(sample))
    vi.stubGlobal('fetch', fetch)
    act(() => {
      view = create(<MonthlyReference point={point} units="metric" />)
    })
    toggle()
    await advance()
    expect(view.root.findAllByType('table')).toHaveLength(0)
    act(() =>
      view.root
        .findAllByType('button')
        .find((button) => button.children.includes('Retry'))!
        .props.onClick(),
    )
    await advance()
    expect(view.root.findAllByType('table')).toHaveLength(1)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
