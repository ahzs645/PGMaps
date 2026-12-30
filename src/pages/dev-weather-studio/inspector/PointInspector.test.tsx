import { csvParse } from 'd3'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ForecastFrame, ForecastRun, WindLevel } from '../forecast'
import { gridSeries } from './gridPoint'
import { pointCsv } from './pointCsv'
import { PointInspector } from './PointInspector'
import { PlaceSearch } from './PlaceSearch'
import { WeatherTrace } from './WeatherTrace'
import { readPointForecast } from './pointForecast'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({
  SizedChart: ({ children }: { children: (width: number) => unknown }) => children(280),
}))

const point = { lat: 53, lng: -123 }
const grid = { north: 54, south: 52, east: -122, west: -124, width: 2, height: 2 }
const times = [Date.UTC(2024, 10, 19, 3), Date.UTC(2024, 10, 19, 6)]
const constant = (value: number) => new Float32Array(4).fill(value)
const run: ForecastRun = {
  model: 'replay',
  grid,
  times,
  stepHours: 3,
  availableFields: ['temperature', 'wind', 'precipitation'],
  availableLevels: ['surface', 500],
  attribution: 'Example model',
  sourceUrl: 'https://example.org',
  frame: (index, level = 'surface'): ForecastFrame => {
    const empty = constant(NaN)
    const speed = level === 'surface' ? 10 : 20
    return {
      grid,
      level,
      accumulationHours: 3,
      time: times[index],
      u: constant(speed),
      v: constant(0),
      cloudLayers: { low: empty, mid: empty, high: empty },
      fields: {
        temperature: new Float32Array([1, 3, 7, 9]),
        apparent: empty,
        humidity: empty,
        pressure: empty,
        pressureAnomaly: empty,
        ivt: empty,
        cloud: empty,
        wind: constant(3.6 * speed),
        gust: empty,
        precipitation: constant(index),
        rain: empty,
        snow: empty,
        cape: empty,
      },
    }
  },
}

const props = { point, run, frameIndex: 0, level: 'surface' as const, accumulationHours: 1, onFrameChange: vi.fn() }

function directRun(level: WindLevel, ...fields: ('temperature' | 'humidity')[]): ForecastRun {
  return {
    ...run,
    model: 'gfs_native',
    availableFields: ['wind', 'pressure', ...fields],
    availableLevels: [level],
    frame: (index) => {
      const frame = run.frame(index, level)
      return {
        ...frame,
        // Keep a finite value even for an unloaded quantity to check that only
        // requested fields reach the point chart and download.
        fields: {
          ...frame.fields,
          temperature: constant(level === 'surface' ? 12 : -22),
          humidity: constant(63),
          pressure: constant(990),
        },
      }
    },
  }
}

const forecast = (temp: number) =>
  Response.json({
    hourly_units: { temperature_2m: '°C' },
    hourly: { time: [1798570800, 1798574400], temperature_2m: [temp, temp + 1] },
  })

describe('point inspector', () => {
  let view: ReactTestRenderer
  afterEach(() => {
    act(() => view?.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('samples the active grid, links the chart and level buttons to the map and never extrapolates', () => {
    const onLevelChange = vi.fn()
    act(() => {
      view = create(<PointInspector {...props} onLevelChange={onLevelChange} />)
    })
    const root = view.root
    expect(root.findByType('strong').children).toEqual(['5°C'])
    expect(root.findByProps({ 'aria-label': 'Graph Precipitation · 3 h' })).toBeTruthy()
    act(() => root.findByType('input').props.onChange({ currentTarget: { valueAsNumber: 1 } }))
    expect(props.onFrameChange).toHaveBeenCalledWith(1)
    act(() => root.findByProps({ 'aria-label': 'Graph Wind at 10 m' }).props.onClick())
    expect(root.findByType('strong').children).toEqual(['36 km/h'])
    act(() =>
      root
        .findAllByType('button')
        .find((b) => b.findAllByType('span').some((span) => span.children[0] === 'Wind profile'))!
        .props.onClick(),
    )
    act(() =>
      root
        .findAllByType('button')
        .find((b) => b.children[0] === '500 hPa')!
        .props.onClick(),
    )
    expect(onLevelChange).toHaveBeenCalledWith(500)
    act(() => view.update(<PointInspector {...props} point={{ lng: -100, lat: 80 }} />))
    expect(root.findAllByType('time')).toHaveLength(0)
    expect(root.findAllByType('strong')).toHaveLength(0)
  })

  it('shows just wind and pressure on a direct NOAA grid and keeps map sources out of point requests', () => {
    vi.useFakeTimers()
    const native = directRun(500)
    act(() => {
      view = create(<PointInspector {...props} run={native} level={500} field="pressure" />)
    })
    const root = view.root
    expect(root.findByType('strong').children).toEqual(['990 hPa'])
    expect(root.findByProps({ 'aria-label': 'Graph Wind at 500 hPa' })).toBeTruthy()
    expect(root.findByProps({ 'aria-label': 'Graph Sea level pressure' })).toBeTruthy()
    expect(root.findAllByType('dt')).toHaveLength(3)
    act(() =>
      root
        .findAllByType('button')
        .find((b) => b.children.includes('Forecast'))!
        .props.onClick(),
    )
    const options = root.findAllByType('option').map((item) => item.props.value)
    expect(options).toContain('gfs_global')
    expect(options).toContain('gem_hrdps_continental')
    expect(options).not.toContain('gfs_native')
    expect(options).not.toContain('hrdps_native')
    expect(options).not.toContain('hrdps_replay')
    expect(options).not.toContain('replay')
  })

  it('uses only direct ECCC 10 m wind and sea level pressure, retaining blank regional gaps and licence', () => {
    const source = directRun('surface')
    const hrdps: ForecastRun = {
      ...source,
      model: 'hrdps_native',
      sourceUrl: 'https://example.org/hrdps',
      attribution: 'ECCC HRDPS · regridded by PGMaps',
      frame(index) {
        const frame = source.frame(index)
        const values = (n: number) => Float32Array.of(n, index ? NaN : n, n, n)
        return {
          ...frame,
          u: values(10),
          v: values(0),
          fields: { ...frame.fields, pressure: values(992), wind: values(36) },
        }
      },
    }
    const fetcher = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetcher)
    act(() => {
      view = create(<PointInspector {...props} run={hrdps} />)
    })
    const root = view.root
    expect(root.findByType('strong').children).toEqual(['36 km/h'])
    expect(root.findAllByType('option').map((item) => item.props.value)).toEqual(['wind', 'pressure'])
    expect(root.findByProps({ 'aria-label': 'Graph Wind at 10 m' })).toBeTruthy()
    expect(root.findByProps({ 'aria-label': 'Graph Sea level pressure' })).toBeTruthy()
    const licence = 'https://eccc-msc.github.io/open-data/en/licence/'
    expect(root.findAllByType('a').map((link) => link.props.href)).toEqual(
      expect.arrayContaining([hrdps.sourceUrl, licence]),
    )
    const series = gridSeries(hrdps, point, 'surface', 24)!
    const [first, second] = csvParse(pointCsv(point, [series]))
    expect(first).toMatchObject({
      model: 'hrdps_native',
      source_url: hrdps.sourceUrl,
      license_url: licence,
      valid_utc: new Date(times[0]).toISOString(),
      wind_level: '10 m',
      wind_speed_kmh: '36',
      wind_from_deg: '270',
      sea_level_pressure_hPa: '992',
      temperature_C: '',
      relative_humidity_percent: '',
      accumulation_hours: '',
    })
    expect(second).toMatchObject({ wind_speed_kmh: '', wind_from_deg: '', sea_level_pressure_hPa: '' })
    expect(gridSeries(hrdps, point, 500, 1)).toBeNull()
    expect(gridSeries(hrdps, point, 'surface', 1, 'humidity')).toBeNull()
    act(() => view.update(<PointInspector {...props} run={hrdps} frameIndex={1} />))
    expect(root.findByType('strong').children).toEqual(['—'])
    act(() => view.update(<PointInspector {...props} run={hrdps} level={500} />))
    expect(root.findAllByType('time')).toHaveLength(0)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('keeps the replay pressure anomaly at sea level and separates its ERA5 baseline from point forecasts', async () => {
    vi.useFakeTimers()
    const pacific: ForecastRun = {
      ...run,
      availableFields: [...run.availableFields, 'pressure', 'pressureAnomaly'],
      frame(index, level) {
        const frame = run.frame(index, level)
        return { ...frame, fields: { ...frame.fields, pressure: constant(943.8), pressureAnomaly: constant(-69.5) } }
      },
    }
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        hourly_units: { pressure_msl: 'hPa', temperature_2m: '°C' },
        hourly: { time: [1798570800], pressure_msl: [994], temperature_2m: [17] },
      }),
    )
    vi.stubGlobal('fetch', fetcher)
    act(() => {
      view = create(<PointInspector {...props} run={pacific} level={500} field="pressureAnomaly" />)
    })
    const root = view.root
    expect(root.findByType('strong').children).toEqual(['-69.5 hPa'])
    expect(root.findAllByType('dd').map((cell) => cell.children[0])).toEqual(
      expect.arrayContaining(['943.8 hPa', '1,013.3 hPa']),
    )
    expect(root.findAllByType('text').map((tick) => tick.children[0])).toContain('0')
    const [row] = csvParse(pointCsv(point, [gridSeries(pacific, point, 500, 3)!]))
    expect(row.sea_level_pressure_anomaly_vs_ERA5_1990_2019_hPa).toBe('-69.5')
    expect(Number(row.ERA5_1990_2019_mean_hPa)).toBeCloseTo(1013.3)
    expect(row.pressure_reference_url).toContain('era5-climatology')
    expect(pointCsv(point, [gridSeries(directRun(500), point, 500, 3)!])).not.toContain('ERA5')
    act(() =>
      root
        .findAllByType('button')
        .find((button) => button.children.includes('Forecast'))!
        .props.onClick(),
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(root.findByType('strong').children).toEqual(['994 hPa'])
    expect(root.findAllByType('a').some((link) => link.props.href.includes('era5-climatology'))).toBe(false)
    expect(String(fetcher.mock.calls[0][0])).not.toMatch(/anomaly/i)
  })

  it('exports only loaded quantities and records the correct height of each', () => {
    const row = (source: ForecastRun, level: WindLevel) =>
      csvParse(pointCsv(point, [gridSeries(source, point, level, 3)!]))[0]
    expect(row(directRun(500, 'temperature'), 500)).toMatchObject({
      wind_level: '500 hPa',
      temperature_level: '500 hPa',
      temperature_C: '-22',
      relative_humidity_level: '',
      relative_humidity_percent: '',
      sea_level_pressure_hPa: '990',
    })
    expect(row(directRun(700, 'humidity'), 700)).toMatchObject({
      wind_level: '700 hPa',
      temperature_level: '',
      temperature_C: '',
      relative_humidity_level: '700 hPa',
      relative_humidity_percent: '63',
    })
    expect(row(directRun('surface', 'temperature', 'humidity'), 'surface')).toMatchObject({
      wind_level: '10 m',
      temperature_level: '2 m',
      temperature_C: '12',
      relative_humidity_level: '2 m',
    })
    expect(row(run, 500)).toMatchObject({ wind_level: '500 hPa', temperature_level: '2 m', temperature_C: '5' })
    expect(gridSeries(directRun(500, 'humidity'), point, 700, 3, 'humidity')).toBeNull()
    expect(gridSeries(directRun(500, 'humidity'), point, 500, 3, 'temperature')).toBeNull()
  })

  it('samples IVT across the column, breaks at missing cells and excludes it from live point data', async () => {
    vi.useFakeTimers()
    const pacific: ForecastRun = {
      ...run,
      availableFields: [...run.availableFields, 'ivt'],
      frame(index, level) {
        const frame = run.frame(index, level)
        const ivt = Float32Array.of(500, 750, 1000, index ? NaN : 1250)
        return { ...frame, fields: { ...frame.fields, ivt } }
      },
    }
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(forecast(15))
    vi.stubGlobal('fetch', fetcher)
    act(() => {
      view = create(<PointInspector {...props} run={pacific} level={500} field="ivt" />)
    })
    const root = view.root
    expect(root.findByType('strong').children).toEqual(['875 kg/(m·s)'])
    expect(root.findByType('input').props['aria-label']).toBe('Vapour transport (IVT) forecast time')
    const [first, second] = csvParse(pointCsv(point, [gridSeries(pacific, point, 500, 3)!]))
    expect(first.ivt_300_1000_hPa_kg_per_m_per_s).toBe('875')
    expect(second.ivt_300_1000_hPa_kg_per_m_per_s).toBe('')
    expect(pointCsv(point, [gridSeries(directRun(500), point, 500, 3)!])).not.toContain('ivt_')
    act(() => view.update(<PointInspector {...props} run={pacific} frameIndex={1} field="ivt" />))
    expect(root.findByType('strong').children).toEqual(['—'])
    act(() =>
      root
        .findAllByType('button')
        .find((button) => button.children.includes('Forecast'))!
        .props.onClick(),
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(root.findAllByType('option').some((item) => item.props.value === 'ivt')).toBe(false)
    expect(root.findByType('strong').children).toEqual(['15°C'])
    expect(String(fetcher.mock.calls[0][0])).not.toMatch(/ivt/i)
  })

  it('separates direct GFS upper air from point forecasts and suppresses a grid from an older level', async () => {
    vi.useFakeTimers()
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(forecast(17))
    vi.stubGlobal('fetch', fetcher)
    const options = {
      ...props,
      run: directRun(500, 'temperature', 'humidity'),
      level: 500 as const,
      field: 'temperature' as const,
    }
    act(() => {
      view = create(<PointInspector {...options} />)
    })
    const root = view.root
    const button = (name: string) => root.findAllByType('button').find((b) => b.children.includes(name))!
    expect(root.findByType('strong').children).toEqual(['-22°C'])
    expect(root.findByProps({ 'aria-label': 'Graph Temperature at 500 hPa' })).toBeTruthy()
    expect(root.findByProps({ 'aria-label': 'Graph Humidity at 500 hPa' })).toBeTruthy()
    expect(fetcher).not.toHaveBeenCalled()
    act(() => button('Forecast').props.onClick())
    expect(root.findAllByType('strong')).toHaveLength(0)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(root.findByType('strong').children).toEqual(['17°C'])
    expect(root.findByProps({ 'aria-label': 'Graph Temperature at 2 m' })).toBeTruthy()
    const params = new URL(String(fetcher.mock.calls[0][0])).searchParams
    expect(params.get('models')).toBe('best_match')
    expect(params.get('hourly')).toContain('temperature_2m')
    expect(params.get('hourly')).not.toContain('500hPa')
    act(() => button('Map grid').props.onClick())
    expect(root.findByType('strong').children).toEqual(['-22°C'])
    act(() => view.update(<PointInspector {...options} level={700} />))
    expect(root.findAllByType('strong')).toHaveLength(0)
    expect(root.findAllByProps({ 'aria-label': 'Download point forecasts in metric units as CSV' })).toHaveLength(0)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('clears the previous chart on switch, aborts superseded loads, and cannot revive it after a failure', async () => {
    vi.useFakeTimers()
    let resolve!: (response: Response) => void
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(forecast(17))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((done) => {
            resolve = done
          }),
      )
      .mockResolvedValueOnce(new Response('', { status: 503 }))
    vi.stubGlobal('fetch', fetcher)
    act(() => {
      view = create(<PointInspector {...props} />)
    })
    const root = view.root
    expect(fetcher).not.toHaveBeenCalled()
    act(() =>
      root
        .findAllByType('button')
        .find((b) => b.children.includes('Forecast'))!
        .props.onClick(),
    )
    const flush = () =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
    const selectModel = (value: string) =>
      act(() => root.findAllByType('select')[0].props.onChange({ target: { value } }))
    await flush()
    expect(root.findByType('strong').children).toEqual(['17°C'])
    selectModel('gem_global')
    expect(root.findAllByType('time')).toHaveLength(0)
    await flush()
    selectModel('ecmwf_ifs025')
    expect(fetcher.mock.calls[1][1]?.signal?.aborted).toBe(true)
    await flush()
    await act(async () => {
      resolve(forecast(41))
    })
    expect(root.findByProps({ role: 'alert' })).toBeTruthy()
    expect(root.findAllByType('strong')).toHaveLength(0)
    expect(root.findAllByType('time')).toHaveLength(0)
    expect(root.findAllByType('input')).toHaveLength(0)
    act(() => view.update(<PointInspector {...props} active={false} />))
    expect(view.toJSON()).toBeNull()
  })

  it('preserves fractional UTC offsets and tiny rainfall amounts on chart axes', () => {
    const { primary } = readPointForecast(
      {
        hourly: { time: [1798568100, 1798571700], precipitation: [0, 0.003] },
        hourly_units: { precipitation: 'mm' },
        timezone: 'Asia/Kathmandu',
        utc_offset_seconds: 20700,
      },
      'gem_global',
    )
    act(() => {
      view = create(
        <WeatherTrace series={primary} units="imperial" field="precipitation" index={0} onChange={vi.fn()} />,
      )
    })
    const ticks = view.root.findAllByType('text').map((item) => item.children[0])
    expect(ticks).toContain('12-29 18:15Z')
    expect(ticks).toContain('12-29 19:15Z')
    expect(new Set(ticks).size).toBe(ticks.length)
    expect(primary.localTime?.(primary.hours[0].time)).toContain('00:00')
  })

  it('keeps the selected variable and instant when a comparison starts later, without reusing old observations', async () => {
    vi.useFakeTimers()
    const times = [1798570800, 1798574400, 1798578000]
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          hourly_units: { temperature_2m: '°C', wind_speed_10m: 'km/h' },
          hourly: { time: times, temperature_2m: [3, 4, 5], wind_speed_10m: [10, 11, 12] },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          hourly_units: {
            temperature_2m_best_match: '°C',
            wind_speed_10m_best_match: 'km/h',
            wind_speed_10m_gem_global: 'km/h',
          },
          hourly: {
            time: times.slice(1),
            temperature_2m_best_match: [6, 7],
            wind_speed_10m_best_match: [20, 21],
            wind_speed_10m_gem_global: [30, 31],
          },
        }),
      )
    vi.stubGlobal('fetch', fetcher)
    act(() => {
      view = create(<PointInspector {...props} />)
    })
    const root = view.root
    const button = (name: string) => root.findAllByType('button').find((b) => b.children.includes(name))!
    const flush = () =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
    act(() => button('Forecast').props.onClick())
    await flush()
    act(() => root.findByProps({ 'aria-label': 'Graph Wind at 10 m' }).props.onClick())
    act(() => root.findByType('input').props.onChange({ currentTarget: { valueAsNumber: 2 } }))
    expect(root.findByType('strong').children).toEqual(['12 km/h'])
    act(() => root.findAllByType('select')[1].props.onChange({ target: { value: 'gem_global' } }))
    expect(root.findAllByType('time')).toHaveLength(0)
    await flush()
    expect(root.findByType('input').props.value).toBe(1)
    expect(root.findByType('strong').children).toEqual(['21 km/h'])
    expect(root.findAllByType('span').some((span) => span.children.includes('31 km/h'))).toBe(true)
    act(() => button('Map grid').props.onClick())
    expect(root.findByType('strong').children).toEqual(['36 km/h'])
    act(() => button('Forecast').props.onClick())
    expect(root.findAllByType('select')[1].props.value).toBe('gem_global')
    act(() => view.update(<PointInspector {...props} active={false} />))
    await flush()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('offers local coordinate input without geocoding and cancels hidden searches', async () => {
    vi.useFakeTimers()
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const onSelect = vi.fn()
    act(() => {
      view = create(<PlaceSearch onSelect={onSelect} />)
    })
    const field = view.root.findByType('input')
    act(() => field.props.onChange({ currentTarget: { value: '53, -123' } }))
    act(() => field.props.onKeyDown({ nativeEvent: {}, key: 'Enter', preventDefault: vi.fn() }))
    expect(onSelect).toHaveBeenCalledWith(point)
    act(() => field.props.onChange({ currentTarget: { value: 'Tokyo' } }))
    act(() => view.update(<PlaceSearch onSelect={onSelect} active={false} />))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(fetcher).not.toHaveBeenCalled()
  })
})
