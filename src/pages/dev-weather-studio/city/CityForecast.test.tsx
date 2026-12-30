import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { dateLabel, HOUR } from '../time'
import { CityForecast } from './CityForecast'
import { cityForecastHours, cityForecastUrl, type ForecastMode } from './forecastInput'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

const pg = { name: 'Prince George', lat: 53.9114, lng: -122.749 }
const van = { name: 'Vancouver', lat: 49.2834, lng: -123.1187 }
const start = Date.UTC(2026, 11, 29, 22)
const now = start + 10 * 60_000
const payload = () => ({
  hourly_units: {
    time: 'unixtime',
    wind_speed_10m: 'km/h',
    wind_direction_10m: '°',
    rain: 'mm',
    showers: 'mm',
    precipitation: 'mm',
  },
  hourly: {
    time: Array.from({ length: 6 }, (_, i) => (start + i * HOUR) / 1000),
    wind_speed_10m: [4.9, 0, 150.1, 20, 20, 150],
    wind_direction_10m: [17, null, 110, 360, null, 359],
    rain: [7, 0.1, 0, 250, null, 250],
    showers: [2, 0.2, 0, 0.1, 1, 0],
    precipitation: [9, 5, 2, 250.1, 4, 250],
  },
})

let view: ReactTestRenderer
afterEach(() => {
  act(() => view?.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('requests one UTC point for 24 hourly choices with explicit units and no place name', () => {
  const url = new URL(cityForecastUrl(pg))
  expect(url.href).not.toContain('Prince')
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    latitude: '53.9114',
    longitude: '-122.7490',
    models: 'best_match',
    timezone: 'GMT',
    timeformat: 'unixtime',
    forecast_hours: '25',
    cell_selection: 'nearest',
    wind_speed_unit: 'kmh',
    precipitation_unit: 'mm',
  })
  expect(url.searchParams.get('hourly')).toContain('rain,showers')
})

it('keeps instantaneous winds, calm without a bearing, and exact slider limits', () => {
  const options = cityForecastHours(payload(), 'wind', now)
  expect(options[0]).toMatchObject({ time: start, values: { speed: 4.9, direction: 17 } })
  expect(options[1].values).toEqual({ speed: 0 })
  expect(options[3].values).toEqual({ speed: 20, direction: 0 })
  for (const i of [2, 4]) expect(options[i].values).toBeUndefined()
  expect(options[5].values).toEqual({ speed: 150, direction: 359 })
})

it('adds only liquid rain and showers for the preceding hour, including across midnight', () => {
  const options = cityForecastHours(payload(), 'rain', now)
  expect(options[0]).toMatchObject({ time: start + HOUR, values: { rain: 0.3 } })
  expect(options[1]).toMatchObject({ time: Date.UTC(2026, 11, 30), values: { rain: 0 } })
  expect(options[2].values).toBeUndefined()
  expect(options[3].values).toBeUndefined()
  expect(options[4].values).toEqual({ rain: 250 })
})

it('rejects stale clocks, unknown units, contradictory amounts and missing components', () => {
  const source = payload()
  expect(() => cityForecastHours(source, 'rain', now + 5 * HOUR)).toThrow()
  source.hourly_units.showers = 'inch'
  expect(cityForecastHours(source, 'rain', now)[0].values).toBeUndefined()
  source.hourly_units.wind_speed_10m = 'm/s'
  expect(cityForecastHours(source, 'wind', now)[0].values).toBeUndefined()
  const inconsistent = payload()
  inconsistent.hourly.precipitation[1] = 0
  expect(cityForecastHours(inconsistent, 'rain', now)[0].values).toBeUndefined()
  inconsistent.hourly_units.time = 'iso8601'
  expect(() => cityForecastHours(inconsistent, 'wind', now)).toThrow()
})

const button = (label: string) => view.root.findAllByType('button').find((b) => b.children.join('') === label)!
function mount(mode: ForecastMode, request: typeof fetch = async () => Response.json(payload())) {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  const fetcher = vi.fn(request)
  vi.stubGlobal('fetch', fetcher)
  const onApply = vi.fn()
  const element = (location = pg) => <CityForecast location={location} mode={mode} onApply={onApply} />
  act(() => {
    view = create(element())
  })
  return { clock, fetcher, onApply, move: () => act(() => view.update(element(van))) }
}
async function click(label: string) {
  await act(async () => {
    await button(label).props.onClick()
  })
}
function choose(i: number) {
  act(() => {
    view.root.findByType('select').props.onChange({ target: { value: String(i) } })
  })
}

it('fetches and applies only by explicit action, then clears the picker on a site change', async () => {
  const { fetcher, onApply, move } = mount('wind')
  expect(fetcher).not.toHaveBeenCalled()
  await click('Use forecast')
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(view.root.findByType('time').props.dateTime).toEqual(new Date(now).toISOString())
  choose(2)
  expect(button('Apply').props.disabled).toBe(true)
  choose(5)
  expect(onApply).not.toHaveBeenCalled()
  await click('Apply')
  expect(onApply).toHaveBeenCalledWith({ speed: 150, direction: 359 }, dateLabel(start + 5 * HOUR, 'utc'))
  move()
  expect(view.root.findAllByType('select')).toHaveLength(0)
  expect(button('Use forecast')).toBeDefined()
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('reports the UTC end of an hourly average rain rate and expires old responses', async () => {
  const { clock, onApply } = mount('rain')
  await click('Use forecast')
  await click('Apply')
  expect(onApply).toHaveBeenCalledWith({ rain: 0.3 }, '1 h ending ' + dateLabel(start + HOUR, 'utc'))
  choose(2)
  expect(button('Apply').props.disabled).toBe(true)
  choose(0)
  clock.mockReturnValue(now + HOUR)
  await click('Apply')
  expect(onApply).toHaveBeenCalledTimes(1)
  expect(view.root.findAllByType('select')).toHaveLength(0)
  expect(button('Retry forecast')).toBeDefined()
})

it('aborts a pending request and discards a late arrival for another site', async () => {
  let resolve!: (r: Response) => void
  const { move, fetcher, onApply } = mount(
    'wind',
    () =>
      new Promise<Response>((r) => {
        resolve = r
      }),
  )
  let pending!: Promise<void>
  act(() => {
    pending = button('Use forecast').props.onClick()
  })
  move()
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true)
  await act(async () => {
    resolve(Response.json(payload()))
    await pending
  })
  expect(view.root.findAllByType('select')).toHaveLength(0)
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(onApply).not.toHaveBeenCalled()
})

it('removes outdated options after a failed refresh and supports retry', async () => {
  const { fetcher } = mount('wind')
  await click('Use forecast')
  fetcher.mockResolvedValueOnce(new Response(null, { status: 429 }))
  await click('Refresh')
  expect(view.root.findAllByType('select')).toHaveLength(0)
  expect(JSON.stringify(view.toJSON())).toContain('rate-limiting')
  await click('Retry forecast')
  expect(button('Apply').props.disabled).toBe(false)
})
