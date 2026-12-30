import { useState } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { csvParse } from 'd3'
import { afterEach, expect, it, vi } from 'vitest'
import { LivePoint, type PointSelection } from './LivePoint'
import { validTime } from './measurements'
import { pointCsv } from './pointCsv'
import { pointForecastUrl, readPointForecast } from './pointForecast'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({
  SizedChart: ({ children }: { children: (width: number) => unknown }) => children(260),
}))

const point = { lat: 53.91, lng: -122.75 }
const start = Date.UTC(2026, 11, 30, 3)
function sample(count: number, paired = false) {
  const time = Array.from({ length: count }, (_, i) => start / 1000 + i * 3600)
  const gfs = time.map((_, i) => (i < 376 ? 8 : null))
  const regional = time.map((_, i) => (i < 40 ? 3 : null))
  return paired
    ? {
        hourly_units: { temperature_2m_gfs_global: '°C', temperature_2m_gem_hrdps_continental: '°C' },
        hourly: { time, temperature_2m_gfs_global: gfs, temperature_2m_gem_hrdps_continental: regional },
      }
    : { hourly_units: { temperature_2m: '°C' }, hourly: { time, temperature_2m: gfs } }
}

it('uses explicit, capped hourly requests for each model or pair and rejects overlong responses', () => {
  const hours = (url: string) => new URL(url).searchParams.get('forecast_hours')
  expect(hours(pointForecastUrl(point, 'gfs_global'))).toBe('120')
  expect(hours(pointForecastUrl(point, 'gfs_global', undefined, '7d'))).toBe('168')
  expect(hours(pointForecastUrl(point, 'icon_seamless', undefined, 'max'))).toBe('180')
  expect(hours(pointForecastUrl(point, 'gem_global', undefined, 'max'))).toBe('240')
  expect(hours(pointForecastUrl(point, 'ecmwf_aifs025_single', 'ecmwf_ifs025', 'max'))).toBe('360')
  expect(hours(pointForecastUrl(point, 'gem_hrdps_continental', 'gfs_global', 'max'))).toBe('384')
  expect(() => readPointForecast(sample(121), 'gfs_global')).toThrow('Invalid hourly')
  expect(() => readPointForecast(sample(385), 'gfs_global', undefined, 'max')).toThrow('Invalid hourly')
  expect(() => readPointForecast(sample(384), 'gem_hrdps_continental', 'gfs_global', 'max')).toThrow(
    'No point coverage',
  )
  const { primary, comparison } = readPointForecast(sample(384, true), 'gem_hrdps_continental', 'gfs_global', 'max')
  expect(primary.hours).toHaveLength(40)
  expect(comparison?.hours).toHaveLength(376)
  const csv = csvParse(pointCsv(point, [primary, comparison!]))
  expect(csv.filter((r) => r.model === 'gem_hrdps_continental')).toHaveLength(40)
  expect(csv.filter((r) => r.model === 'gfs_global')).toHaveLength(376)
})

let view: ReactTestRenderer
afterEach(() => {
  if (view) act(() => view.unmount())
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function Harness({ lng = point.lng, initial }: { lng?: number; initial: PointSelection }) {
  const [selection, setSelection] = useState(initial)
  return (
    <LivePoint
      point={{ ...point, lng }}
      units="metric"
      field="temperature"
      onFieldChange={() => {}}
      selection={selection}
      onSelection={setSelection}
    />
  )
}

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
const choose = (label: string) =>
  act(() =>
    view.root
      .findAllByType('button')
      .find((button) => button.children.includes(label))!
      .props.onClick(),
  )

it('navigates the full comparison without inserting values for the shorter primary forecast', async () => {
  vi.useFakeTimers()
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(sample(120, true)))
    .mockResolvedValueOnce(Response.json(sample(384, true)))
  vi.stubGlobal('fetch', fetcher)
  act(() => {
    view = create(<Harness initial={{ model: 'gem_hrdps_continental', compare: 'gfs_global' }} />)
  })
  await flush()
  choose('16 days')
  await flush()
  const root = view.root
  expect(root.findByType('input').props.max).toBe(375)
  const forward = (hours: string) => act(() => root.findByProps({ 'aria-label': 'Forward ' + hours }).props.onClick())
  forward('24 hours')
  forward('24 hours')
  forward('1 hour')
  expect(root.findByType('input').props.value).toBe(49)
  expect(root.findByType('strong').children).toEqual(['—'])
  expect(root.findByType('input').props['aria-valuetext']).toContain('HRDPS No data · GFS 8°C')
  expect(root.findByType('time').props.dateTime).toBe(new Date(start + 49 * 3600_000).toISOString())
  expect(root.findAllByType('p').some((p) => p.children.includes('ends ' + validTime(start + 39 * 3600_000)))).toBe(
    true,
  )
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('cancels the longer request and requires a new opt-in when location or model changes', async () => {
  vi.useFakeTimers()
  let finish!: (response: Response) => void
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(sample(120)))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    .mockResolvedValueOnce(Response.json(sample(120)))
    .mockResolvedValueOnce(Response.json(sample(168)))
    .mockResolvedValueOnce(Response.json(sample(120)))
  vi.stubGlobal('fetch', fetcher)
  const initial = { model: 'gfs_global' } as const
  act(() => {
    view = create(<Harness initial={initial} />)
  })
  await flush()
  choose('16 days')
  await flush()
  expect(view.root.findAllByType('strong')).toHaveLength(0)
  act(() => view.update(<Harness initial={initial} lng={-121} />))
  expect(fetcher.mock.calls[1][1]?.signal?.aborted).toBe(true)
  await flush()
  await act(async () => finish(Response.json(sample(384))))
  expect(view.root.findByType('input').props.max).toBe(119)
  choose('7 days')
  await flush()
  expect(view.root.findByType('input').props.max).toBe(167)
  act(() => view.root.findAllByType('select')[0].props.onChange({ target: { value: 'gem_regional' } }))
  await flush()
  expect(fetcher.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('forecast_hours'))).toEqual([
    '120',
    '384',
    '120',
    '168',
    '120',
  ])
  expect(view.root.findByType('input').props.max).toBe(83)
  expect(view.root.findAllByProps({ 'aria-label': 'Point forecast duration' })).toHaveLength(0)
})
