import { replayPath } from '../testing/replayPath'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { csvParse } from 'd3'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { GFS_ATMOSPHERE_LEVELS, GFS_ATMOSPHERE_PROVIDER, type ForecastAtmosphere, type WindLevel } from '../forecast'
import { decodeInterior } from '../forecast/interior'
import { nativeRun } from '../forecast/native'
import { GFS_STEPS } from '../forecast/nativeGrid'
import { ECCC_LICENCE, gridSeries } from './gridPoint'
import { surfaceReference } from './monthlyClimate'
import { pointCsv } from './pointCsv'
import { PointInspector } from './PointInspector'
import { airProfile } from './profileSample'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({
  SizedChart: ({ children }: { children: (width: number) => unknown }) => children(280),
}))

const archive = readFileSync(replayPath('hrdps-interior.bin.gz'))
const run = decodeInterior(gunzipSync(archive))
const { west, east, north, south } = run.grid
const point = { lng: (west + east) / 2, lat: (north + south) / 2 }

function gfsSnapshot(level: WindLevel = 850) {
  const grid = { west: -123, east: -122.5, north: 54, south: 53.5, width: 2, height: 2 }
  const plane = (value: number) => new Float32Array(4).fill(value)
  const issued = Date.UTC(2026, 11, 29)
  const source = nativeRun(
    { grid, issued, level, firstLead: 3 },
    Array.from({ length: GFS_STEPS }, () => ({ u: plane(20), v: plane(0), pressure: plane(1008), ranges: {} })),
  )
  const atmosphere: ForecastAtmosphere = {
    grid: { ...grid },
    issuedAt: issued,
    time: source.times[1],
    provider: GFS_ATMOSPHERE_PROVIDER,
    sourceUrl: source.sourceUrl,
    terrain: plane(600),
    surfacePressure: plane(940),
    temperature: plane(4),
    humidity: plane(76),
    u: plane(3),
    v: plane(4),
    pressure: plane(1008),
    levels: GFS_ATMOSPHERE_LEVELS.map((level) => ({
      level,
      height: plane(level === 925 ? 560 : (1000 - level) * 10),
      humidity: level === 700 ? Float32Array.of(62, 62, NaN, 62) : plane(62),
      u: plane(level === 250 ? 90 : 20),
      v: plane(0),
    })),
  }
  return { source, atmosphere }
}

it('reads all discrete pressure levels and the surface at the centre of the 06 UTC HRDPS grid', () => {
  const profile = airProfile(run, point, 1)!
  expect(profile.time).toBe(Date.UTC(2026, 11, 29, 6))
  expect(profile.rows).toHaveLength(15)
  expect(profile.terrain).toBe(606)
  expect(profile.surfacePressure).toBeCloseTo(922.9)
  expect(profile.rows[0].level).toBe(300)
  const byLevel = (target: number | 'surface') => profile.rows.find((row) => row.level === target)!
  expect(byLevel(925)).toMatchObject({ wind: NaN, height: NaN, humidity: NaN })
  expect(byLevel(900)).toMatchObject({ height: 810, mapLevel: undefined })
  expect(byLevel(850).wind).toBeCloseTo(Math.hypot(1.3, 21.3) * 3.6)
  expect(byLevel(850).humidity).toBeCloseTo(61.9)
  expect(byLevel(850).height).toBe(1271)
  expect(byLevel('surface').humidity).toBeCloseTo(67.8)
  expect(airProfile(run, { ...point, lng: east + 0.1 }, 1)).toBeNull()
  expect(airProfile(run, point, -1)).toBeNull()
  expect(airProfile({ ...run, atmosphere: () => run.atmosphere!(0) }, point, 1)).toBeNull()
})

it('matches the map between grid nodes and leaves gaps when one neighbour is below terrain', () => {
  const between = { ...point, lng: point.lng + (east - west) / (2 * (run.grid.width - 1)) }
  const series = gridSeries(run, between, 850, 3)!
  for (const [index, hour] of series.hours.entries()) {
    const row = airProfile(run, between, index)!.rows.find((r) => r.level === 850)!
    expect(row.wind).toBeCloseTo(hour.wind)
    expect(row.direction).toBeCloseTo(hour.direction)
    expect(row.humidity).toBeCloseTo(hour.humidity)
  }

  const air = run.atmosphere!(1)
  const layer = air.levels.find((r) => r.level === 850)!
  const height = layer.height.slice()
  height[Math.floor(height.length / 2) + 1] = NaN
  const masked = { ...run, atmosphere: () => ({ ...air, levels: [{ ...layer, height }] }) }
  expect(airProfile(masked, point, 1)!.rows[0].humidity).toBeCloseTo(61.9)
  expect(airProfile(masked, between, 1)!.rows[0]).toMatchObject({ wind: NaN, height: NaN, humidity: NaN })
})

it('keeps humidity at the selected pressure and temperature at 2 m in monthly comparisons and CSV', () => {
  const upper = gridSeries(run, point, 850, 3)!
  const surface = gridSeries(run, point, 'surface', 3)!
  expect(gridSeries(run, point, 250, 3)).toBeNull()
  expect(upper.hours[1].humidity).toBeCloseTo(61.9)
  expect(upper.hours[1].temperature).toBeCloseTo(1.2)
  expect(upper.hours[1].pressure).toBe(995)
  expect(surfaceReference(upper, 1)).toMatchObject({
    temperature: surface.hours[1].temperature,
    humidity: NaN,
    wind: NaN,
  })
  expect(surfaceReference(surface, 1)?.humidity).toBeCloseTo(67.8)
  expect(csvParse(pointCsv(point, [upper]))[1]).toMatchObject({
    model: 'hrdps_replay',
    temperature_level: '2 m',
    relative_humidity_level: '850 hPa',
    wind_level: '850 hPa',
    license_url: ECCC_LICENCE,
    accumulation_hours: '',
  })
  expect(csvParse(pointCsv(point, [surface]))[1]).toMatchObject({ relative_humidity_level: '2 m', wind_level: '10 m' })
})

it('samples only the matching direct GFS snapshot without borrowing a surface or adjacent pressure value', () => {
  const { source, atmosphere } = gfsSnapshot()
  const profile = airProfile(source, point, 1, atmosphere)!
  const row = (target: number | 'surface') => profile.rows.find((r) => r.level === target)
  expect(profile.rows).toHaveLength(10)
  expect(profile.rows[0].level).toBe(250)
  expect(row(975)).toMatchObject({ wind: NaN, humidity: NaN, height: NaN })
  expect(row(925)).toMatchObject({ wind: NaN, humidity: NaN, height: NaN })
  expect(row(850)).toMatchObject({ wind: 72, humidity: 62, height: 1500, mapLevel: undefined })
  expect(row(700)).toMatchObject({ wind: 72, humidity: NaN })
  expect(row('surface')).toMatchObject({ wind: 18, humidity: 76 })
  expect(airProfile(source, point, 0, atmosphere)).toBeNull()
  expect(airProfile(source, point, 1)).toBeNull()
  expect(airProfile(source, point, 1, { ...atmosphere, provider: 'ECCC HRDPS' })).toBeNull()
  expect(airProfile(source, point, 1, { ...atmosphere, issuedAt: atmosphere.issuedAt - 6 * 3600_000 })).toBeNull()
  const shifted = { ...atmosphere.grid, west: -123.5, east: -123 }
  expect(airProfile(source, point, 1, { ...atmosphere, grid: shifted })).toBeNull()
  expect(airProfile(run, point, 1, atmosphere)?.provider).toBe('ECCC HRDPS')
})

let view: ReactTestRenderer
afterEach(() => act(() => view?.unmount()))

it('keeps direct GFS rows read-only, highlights the map level and removes the snapshot as time changes', () => {
  const { source, atmosphere } = gfsSnapshot()
  const props = {
    point,
    run: source,
    atmosphere,
    frameIndex: 1,
    accumulationHours: 3,
    onFrameChange: vi.fn(),
    onLevelChange: vi.fn(),
  }
  act(() => {
    view = create(<PointInspector {...props} level={850} />)
  })
  const root = view.root
  expect(root.findByType('tbody').findAllByType('button')).toHaveLength(0)
  expect(root.findByProps({ 'aria-current': 'true' }).children).toContain('850')
  expect(root.findAllByType('a').some((link) => link.children.includes(atmosphere.provider))).toBe(true)
  expect(root.findAllByType('option').map((option) => option.props.value)).toEqual(['wind', 'pressure'])
  expect(csvParse(pointCsv(point, [gridSeries(source, point, 850, 3)!]))[1].relative_humidity_percent).toBe('')
  act(() => view.update(<PointInspector {...props} level={850} frameIndex={2} />))
  expect(root.findAllByType('table')).toHaveLength(0)
  act(() => view.update(<PointInspector {...props} level={850} atmosphere={null} />))
  expect(root.findAllByType('table')).toHaveLength(0)
  act(() => view.update(<PointInspector {...props} run={gfsSnapshot(200).source} level={200} />))
  expect(root.findByType('tbody').findAllByType('tr')).toHaveLength(10)
  expect(root.findAllByProps({ 'aria-current': 'true' })).toHaveLength(0)
  expect(props.onLevelChange).not.toHaveBeenCalled()
})

it('links the map only to supported pressure levels and updates the chart labels at the surface', () => {
  const props = {
    point,
    run,
    frameIndex: 1,
    field: 'humidity' as const,
    accumulationHours: 3,
    onFrameChange: vi.fn(),
    onLevelChange: vi.fn(),
  }
  act(() => {
    view = create(<PointInspector {...props} level={850} />)
  })
  const root = view.root
  expect(root.findByProps({ 'aria-label': 'Graph Humidity at 850 hPa' })).toBeTruthy()
  expect(root.findByProps({ 'aria-label': 'Graph Temperature at 2 m' })).toBeTruthy()
  expect(root.findByType('strong').children).toEqual(['62%'])
  expect(root.findByType('tbody').findAllByType('tr')).toHaveLength(15)
  expect(root.findAllByProps({ 'aria-label': 'Use 900 hPa on the map' })).toHaveLength(0)
  act(() => root.findByProps({ 'aria-label': 'Use 700 hPa on the map' }).props.onClick())
  expect(props.onLevelChange).toHaveBeenCalledWith(700)
  act(() => view.update(<PointInspector {...props} level="surface" />))
  expect(root.findByProps({ 'aria-label': 'Graph Humidity at 2 m' })).toBeTruthy()
  expect(root.findByType('strong').children).toEqual(['68%'])
})
