import { replayPath } from '../testing/replayPath'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { decodeReplay } from '../forecast/replay'
import { FORECAST_FIELDS, type ForecastFrame } from '../forecast/types'
import { columnReading, sectionGrid, sectionImage } from './section'
import { SectionPlot } from './SectionPlot'
import { PALETTE } from './transfer'
import { DEFAULT_STORM_SETTINGS, type StormSettings } from './types'
import { displaySettings, estimateStormVolume } from './volume'

const level: StormSettings = { ...DEFAULT_STORM_SETTINGS, section: 'level', cut: 10, style: 'cloud', threshold: 5 }

function forecast(southwestCover = 56, hour = 0) {
  const missing = new Float32Array(4).fill(NaN)
  const fields = Object.fromEntries(FORECAST_FIELDS.map((key) => [key, missing])) as ForecastFrame['fields']
  // NW has rain, NE has partial cloud data, SW only total cover, SE no cloud data.
  fields.precipitation = Float32Array.of(3, 0, NaN, 0)
  fields.cloud = Float32Array.of(100, 76, southwestCover, NaN)
  return estimateStormVolume({
    time: Date.UTC(2024, 10, 20, hour),
    grid: { west: -130, east: -129, south: 51, north: 52, width: 2, height: 2 },
    level: 'surface',
    accumulationHours: 3,
    u: missing,
    v: missing,
    fields,
    cloudLayers: {
      low: Float32Array.of(80, 31.2, NaN, NaN),
      mid: Float32Array.of(10, 0, NaN, NaN),
      high: Float32Array.of(100, NaN, NaN, NaN),
    },
  })!
}

it('shows dry cloud layers on the Pacific +24 h cross-section in the default forecast style', () => {
  const file = replayPath('gfs-pacific-20241119.bin.gz')
  const run = decodeReplay(Uint8Array.from(gunzipSync(readFileSync(file))).buffer)
  const volume = estimateStormVolume(run.frame(7))!
  const settings = displaySettings(volume, { ...DEFAULT_STORM_SETTINGS, section: 'ew' })
  const { width, voxel } = sectionGrid(volume, settings)
  const col = 60
  const row = 12
  const i = voxel(col, row)
  const reading = columnReading(volume, i, settings)
  expect(reading.location).toBe('51.000°, -130.000°')
  expect(reading.cover).toBe('Low 0.4% · Mid 100% · High 100%')
  expect(reading.lines).toEqual(['No estimated echo'])
  expect(volume.estimate.cloud[i]).toBeGreaterThan(240)
  const alpha = (col + width * row) * 4 + 3
  expect(sectionImage(volume, settings).rgba[alpha]).toBe(volume.estimate.cloud[i])
  const reflectivity = { ...settings, style: 'reflectivity' as const }
  expect(sectionImage(volume, reflectivity).rgba[alpha]).toBe(0)
  expect(columnReading(volume, i, reflectivity).cover).toBeUndefined()
})

it('keeps echo colours opaque and applies the threshold only to echoes', () => {
  const volume = forecast()
  const i = sectionGrid(volume, level).voxel(0, 0)
  const code = volume.data[i]
  expect(code).toBeGreaterThan(0)
  const { rgba } = sectionImage(volume, level)
  expect([...rgba.slice(0, 4)]).toEqual([...PALETTE.slice(code * 4, code * 4 + 4)])
  const filtered = sectionImage(volume, { ...level, threshold: 70 })
  expect(filtered.rgba[3]).toBe(volume.estimate.cloud[i])
  expect(filtered.rgba[3]).toBeGreaterThan(0)
  expect(filtered.rgba.slice(4)).toEqual(rgba.slice(4))
  expect(rgba[15]).toBe(0)
})

it('reports source percentages in south-to-north order, including total-only cover and missing precipitation', () => {
  const volume = forecast()
  const ns = { ...level, section: 'ns' as const, cut: 0 }
  const { voxel } = sectionGrid(volume, ns)
  expect(columnReading(volume, voxel(0, 1), ns)).toMatchObject({
    location: '51.000°, -130.000°',
    cover: 'Total cover 56% · No layer breakdown',
    lines: ['Precipitation unavailable'],
  })
  expect(columnReading(volume, voxel(1, 1), ns).cover).toBe('Low 80% · Mid 10% · High 100%')
})

it('distinguishes unavailable precipitation from a dry forecast in reflectivity mode', () => {
  const volume = forecast()
  const settings = { ...level, style: 'reflectivity' as const }
  const { voxel } = sectionGrid(volume, settings)
  const missing = columnReading(volume, voxel(0, 1), settings)
  expect(missing.lines).toEqual(['Precipitation unavailable'])
  expect(missing.cover).toBeUndefined()
  expect(columnReading(volume, voxel(1, 1), settings).lines).toEqual(['No estimated echo'])
})

let view: ReactTestRenderer | undefined
afterEach(() => {
  act(() => view?.unmount())
  view = undefined
})

it('reads the full column by keyboard or touch and clears the selection', () => {
  act(() => {
    view = create(<SectionPlot volume={forecast()} settings={level} />)
  })
  const plot = view!.root.findByProps({ role: 'button' })
  expect(plot.props['aria-label']).toMatch(/^Forecast cloud and echo slice at/)
  const note = view!.root.findByProps({ id: plot.props['aria-describedby'] })
  expect(note.children.join('')).toContain('illustrative heights')
  const key = (key: string) =>
    act(() => plot.props.onKeyDown({ key, preventDefault: vi.fn(), stopPropagation: vi.fn() }))
  const output = view!.root.findByType('output')
  const rows = () => output.findAllByType('span').map((line) => line.children.join(''))
  key('Enter')
  expect(rows()).toContain('Cloud cover unavailable')
  key('ArrowUp')
  expect(rows()).toContain('Low 31.2% · Mid 0% · High unavailable')
  key('ArrowLeft')
  expect(rows()).toContain('Low 80% · Mid 10% · High 100%')
  act(() =>
    plot.props.onClick({
      detail: 1,
      clientX: 5,
      clientY: 150,
      currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 160 }) },
    }),
  )
  expect(rows()).toContain('Total cover 56% · No layer breakdown')
  // A selected column follows its source on the timeline, even when the next
  // frame has no cloud data. Reflectivity mode drops the layer readout.
  const updated = forecast(NaN, 3)
  act(() => view!.update(<SectionPlot volume={updated} settings={level} />))
  expect(rows()).toContain('Cloud cover unavailable')
  expect(rows()).not.toContain('Total cover 56% · No layer breakdown')
  act(() => view!.update(<SectionPlot volume={updated} settings={{ ...level, style: 'reflectivity' }} />))
  expect(rows()).not.toContain('Cloud cover unavailable')
  expect(plot.props['aria-label']).toMatch(/^Reflectivity slice at/)
  act(() => view!.update(<SectionPlot volume={updated} settings={level} />))
  key('Escape')
  expect(rows()).toEqual([])
})
