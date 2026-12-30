import { replayPath } from '../testing/replayPath'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { renderToStaticMarkup } from 'react-dom/server'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { decodeInterior } from '../forecast/interior'
import { GFS_SOURCE, type ForecastAtmosphere } from '../forecast/types'
import type { RadarVolume } from '../radar-volume/types'
import { probeLabel } from './annotations'
import { enterFlight } from './flight'
import { flightAnnouncement, flightSample, flightTerrain, flightUpperWind } from './flightOverlay'
import { volumeRelief } from './ground'
import { humidityVolume } from './humidity'
import { terrainFraction, terrainMetres, terrainProfile } from './profile'
import { DEFAULT_CAMERA } from './projection'
import { columnReading, sectionCaption, sectionGrid, sectionImage, sliceReading } from './section'
import { SectionPlot } from './SectionPlot'
import { StormControls } from './StormControls'
import { humidityColour, pairedSurface } from './transfer'
import { DEFAULT_STORM_SETTINGS } from './types'
import { radarCode } from './volume'
import { aboveWindCut, windFraction } from './wind'

const ew = { ...DEFAULT_STORM_SETTINGS, section: 'ew' as const, wind: true }
const mrms: RadarVolume = {
  site: 'MRMS',
  time: '2021-11-15T15:00:49Z',
  bounds: [-123, 48, -121, 50],
  width: 2,
  height: 2,
  depth: 4,
  datum: 'asl',
  bottomKm: 0.375,
  topKm: 1.375,
  sourceLevelsKm: [0.5, 0.75, 1, 1],
  data: Uint8Array.of(0, 1, radarCode(22), 1, 0, 1, radarCode(31), 1, 0, 1, radarCode(40), 1, 0, 1, radarCode(40), 1),
  terrain: { width: 4, height: 2, metres: Float32Array.of(440, 460, 650, 650, 0, 0, 160, 180) },
}

it('shows original radar levels, missing masks and ASL heights on repeated MRMS planes', () => {
  expect(sliceReading(mrms, 0)).toBe('No coverage · 0.5 km ASL')
  expect(sliceReading(mrms, 1)).toBe('No data · 0.5 km ASL')
  expect(flightSample(mrms, 0.25, 0.75, 0.36)).toBe('31 dBZ · 0.75 km ASL')
  expect(sectionCaption(mrms, { ...ew, section: 'level', cut: 100 })).toBe('1.0 km ASL')
  expect(probeLabel(mrms, 14, ew).slice(0, -1)).toEqual([
    'Column peak 40 dBZ · 1.0 km ASL',
    '≥20 dBZ top · 1.0 km ASL (grid limit)',
  ])
  expect(probeLabel(mrms, 6, ew)[0]).toBe('Echo 31 dBZ · 0.75 km ASL')
  const html = renderToStaticMarkup(<StormControls volume={mrms} settings={ew} onChange={vi.fn()} />)
  expect(html).toContain('3 radar levels above sea level')
  expect(html).not.toContain('antenna')
})

it('drapes native elevations on an independent grid even below the first radar plane', () => {
  expect(volumeRelief(mrms)).toBe(mrms.terrain)
  expect(terrainMetres(mrms, 0.25, 0.25)).toBe(0)
  expect(terrainFraction(mrms, 0.25, 0.25)).toBeCloseTo(-0.375)
  expect(terrainProfile(mrms, ew, mrms.terrain!)).toEqual([450, 650])
  expect(terrainFraction(mrms, 0.25, 0.75)).toBeCloseTo(0.075)
  expect(flightTerrain(mrms, 0.25, 0.75, 1.25)).toBe('~0.8 km AGL · Not for navigation')
  const plot = (volume: RadarVolume) => renderToStaticMarkup(<SectionPlot volume={volume} settings={ew} />)
  expect(plot(mrms)).toContain('NOAA ETOPO')
  expect(plot({ ...mrms, terrain: undefined })).not.toContain('NOAA ETOPO')
})

it('reveals a phone reading once without moving keyboard focus, the page, or later samples', () => {
  const panel = { scrollTop: 75, getBoundingClientRect: () => ({ top: 292, bottom: 538 }) }
  const focus = vi.fn()
  const plot = {
    focus,
    closest: (selector: string) => (selector === '.ws-scroll' ? panel : null),
    getBoundingClientRect: () => ({ top: 420 }),
  }
  const output = { getBoundingClientRect: () => ({ bottom: 644 }) }
  let phone = true
  vi.stubGlobal('window', { matchMedia: () => ({ matches: phone }) })
  let view: ReactTestRenderer | undefined
  try {
    act(() => {
      view = create(<SectionPlot volume={mrms} settings={ew} />, {
        createNodeMock: ({ type }) => (type === 'output' ? output : type === 'div' ? plot : null),
      })
    })
    const control = view!.root.findByProps({ role: 'button' })
    const key = (key: string) =>
      act(() => control.props.onKeyDown({ key, preventDefault: vi.fn(), stopPropagation: vi.fn() }))
    key('Enter')
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(panel.scrollTop).toBe(75 + 112)
    key('ArrowLeft')
    expect(panel.scrollTop).toBe(75 + 112)
    key('Escape')
    key('ArrowUp')
    expect(panel.scrollTop).toBe(75 + 224)
    key('Escape')
    phone = false
    key('Enter')
    expect(panel.scrollTop).toBe(75 + 224)
    expect(focus).toHaveBeenCalledTimes(2)
  } finally {
    act(() => view?.unmount())
    vi.unstubAllGlobals()
  }
})

it('keeps HRDPS humidity, native terrain and geopotential-level flight winds distinct near Prince George', () => {
  const bytes = readFileSync(replayPath('hrdps-interior.bin.gz'))
  const frame = decodeInterior(gunzipSync(bytes)).atmosphere!(1)
  const volume = humidityVolume(frame)
  expect(volumeRelief(volume)?.metres).toBe(frame.terrain)
  expect(volumeRelief(volume)).toBe(volumeRelief({ ...volume }))
  expect(terrainMetres(volume, 0.5, 0.5)).toBe(606)
  expect(windFraction(volume, volume.surfaceFlow!, 0.5, 0.5)).toBeCloseTo(0.616 / 11)
  expect(aboveWindCut(volume, volume.surfaceFlow!, 0.5 / 11)).toBe(true)
  expect(aboveWindCut(volume, volume.surfaceFlow!, 0.7 / 11)).toBe(false)
  expect(flightSample(volume, 0.5, 0.5, 0.7 / 11)).toBe('No RH data · 0.7 km ASL')
  expect(flightSample(volume, 0.5, 0.5, 3.1 / 11)).toBe('71% RH · 3.1 km ASL')
  expect(flightUpperWind(volume, 0.5, 0.5, 3.1 / 11)).toBe('HRDPS wind ~3.1 km ASL · 700–650 hPa · 61 km/h from 214°')
  const settings = { ...ew, humidityThreshold: 50 }
  const { width, height, rgba } = sectionImage(volume, settings)
  const pixel = (z: number) => {
    const offset = 4 * ((height - 1 - z) * width + 60)
    return [...rgba.slice(offset, offset + 4)]
  }
  expect(pixel(2)).toEqual([59, 105, 88, 255])
  expect(pixel(3)).toEqual([0, 0, 0, 0])
  expect(pixel(4)).toEqual([...humidityColour(57.5), 255])
  expect(pixel(22)).toEqual([0, 0, 0, 0])
  const index = sectionGrid(volume, settings).voxel(60, height - 1 - 4)
  const lines = probeLabel(volume, index, settings)
  expect(lines[0]).toBe('Cell 57.5% RH · 0.9 km ASL')
  expect(lines[2]).toContain('Highest ≥50% RH')
  const html = renderToStaticMarkup(<StormControls volume={volume} settings={settings} onChange={vi.fn()} />)
  expect(html).toContain('Minimum humidity')
  expect(html).toContain('HRDPS geopotential')
  expect(html).not.toMatch(/dBZ|Simulated effects|GFS|antenna/)
})

it('renders all nine GFS layers, including a below-sea-level valley and a masked ridge at the date line', () => {
  const field = (n: number) => new Float32Array(4).fill(n)
  const heights = [-250, 450, 1500, 3000, 4300, 5600, 7300, 9300, 11600]
  const terrain = Float32Array.of(-300, 1000, 600, 0)
  const surfacePressure = Float32Array.of(1020, 900, 920, 1000)
  const levels = [975, 925, 850, 700, 600, 500, 400, 300, 250].map((level, k) => {
    const plane = (value: number) =>
      Float32Array.from(terrain, (ground, i) => (level < surfacePressure[i] && heights[k] > ground ? value : NaN))
    return { level, height: plane(heights[k]), u: plane(10), v: plane(0), humidity: plane(k ? 70 : 30) }
  })
  const frame: ForecastAtmosphere = {
    grid: { width: 2, height: 2, west: 179.5, east: 180, south: 45.5, north: 46 },
    provider: 'NOAA / NCEP GFS 0.5°',
    sourceUrl: GFS_SOURCE,
    time: Date.UTC(2026, 11, 30, 6),
    issuedAt: Date.UTC(2026, 11, 30),
    terrain,
    surfacePressure,
    levels,
    temperature: field(0),
    humidity: field(100),
    pressure: field(1013),
    u: field(4),
    v: field(3),
  }
  const volume = humidityVolume(frame)
  expect(volume).toMatchObject({ site: 'GFS', datum: 'asl', bottomKm: -0.6, topKm: 12, depth: 63 })
  expect(terrainMetres(volume, 0.25, 0.75)).toBe(-300)
  const z = (km: number) => (km - volume.bottomKm) / (volume.topKm - volume.bottomKm)
  expect(windFraction(volume, volume.surfaceFlow!, 0.25, 0.75)).toBeCloseTo(z(-0.29))
  expect(flightSample(volume, 0.25, 0.75, z(-0.1))).toBe('38.5% RH · -0.1 km ASL')
  expect(flightSample(volume, 0.75, 0.75, z(1.3))).toBe('No RH data · 1.3 km ASL')
  expect(flightSample(volume, 0.25, 0.75, z(11.5))).toBe('70% RH · 11.5 km ASL')
  expect(flightSample(volume, 0.25, 0.75, z(11.7))).toBe('No RH data · 11.7 km ASL')
  expect(flightUpperWind(volume, 0.75, 0.75, z(1.3))).toContain('Outside 1.5–11.6 km ASL')
  expect(flightUpperWind(volume, 0.75, 0.75, z(2.5))).toBe('GFS wind ~2.5 km ASL · 850–700 hPa · 36 km/h from 270°')
  const reading = flightAnnouncement(volume, { ...DEFAULT_CAMERA, flight: [0.25, 0.75, z(-0.1)] })
  expect(reading).toContain('Flight at 0.1 km below sea level')
  expect(reading).toContain('About 0.2 km above model terrain')
  expect(reading).toContain('975–925 hPa')
  expect(reading).not.toContain('HRDPS')
  const html = renderToStaticMarkup(<StormControls volume={volume} settings={ew} onChange={vi.fn()} />)
  expect(html).toContain('975 and 250 hPa')
  expect(html).toContain('GFS geopotential')
  expect(html).not.toMatch(/HRDPS|dBZ|Simulated effects|antenna/)
  const plateau = humidityVolume({
    ...frame,
    terrain: field(5100),
    surfacePressure: field(530),
    levels: frame.levels.map((layer) =>
      layer.level > 500 ? { ...layer, height: field(NaN), u: field(NaN), v: field(NaN), humidity: field(NaN) } : layer,
    ),
  })
  const eye = enterFlight(plateau, ew).flight!
  expect(flightSample(plateau, ...eye)).toBe('70% RH · 5.7 km ASL')
  expect(flightUpperWind(plateau, ...eye)).toContain('500–400 hPa')
})

it('pairs a recent station with the requested GOES independently of Tampa, including an overnight acquisition', () => {
  const volume: RadarVolume = {
    width: 2,
    height: 2,
    depth: 2,
    site: 'KFTG',
    time: '2026-12-30T00:00:34Z',
    bounds: [-105, 39, -104, 40],
    antennaMetres: 1700,
    bottomKm: 0,
    topKm: 0.8,
    data: Uint8Array.of(0, 0, radarCode(26), 0, 0, 0, radarCode(45), 0),
    companion: {
      site: 'GOES-19',
      sourceUrl: 'https://example.org/cloud.nc',
      time: '2026-12-29T23:55:00Z',
      startTime: '2026-12-29T23:55:03Z',
      endTime: '2026-12-30T00:04:23Z',
      heights: Float32Array.of(1.1, 2.9, 1.9, NaN),
    },
  }
  // The first two heights are outside the radar's 1.7–2.5 km ASL range.
  expect([...pairedSurface(volume)!]).toEqual([0, 0, 255, 0, 0, 0, 0, 0])
  expect(columnReading(volume, 0, ew).lines).toContain('GOES-19 top · 1.10 km ASL')
  expect(flightSample(volume, 0.25, 0.75, 0.25, false)).toContain('GOES-19 top 1.90 km ASL')
  expect(flightTerrain(volume, 0.25, 0.75, 1.2)).toBeNull()
  const html = renderToStaticMarkup(<StormControls volume={volume} settings={ew} onChange={vi.fn()} />)
  expect(html).toContain('GOES-19')
  expect(html).toContain('2026-12-29 23:55–2026-12-30 00:04 UTC')
  expect(html).toContain('KFTG antenna is 1700 m')
  expect(html).not.toMatch(/KTBW|GOES-16|ETOPO|3DEP|36 m/)
})

it('aligns paired GOES and wind heights above sea level with KTBW antenna-relative echoes, preserving independent masks', () => {
  const plane = (level: number, height: number, u: number) => ({
    level,
    height: new Float32Array(4).fill(height),
    u: new Float32Array(4).fill(u),
    v: new Float32Array(4),
  })
  const volume: RadarVolume = {
    width: 2,
    height: 2,
    depth: 2,
    site: 'KTBW',
    time: '2024-10-09T19:15:36Z',
    bottomKm: 0,
    topKm: 0.8,
    bounds: [-84, 26, -82, 28],
    antennaMetres: 36,
    terrain: { width: 2, height: 2, metres: Float32Array.of(0, 104, 5, 11) },
    data: Uint8Array.of(0, 0, radarCode(26), 0, 0, 0, radarCode(45), 0),
    companion: {
      site: 'GOES-16',
      sourceUrl: 'https://example.org',
      startTime: '2024-10-09T19:10:00Z',
      endTime: '2024-10-09T19:20:00Z',
      time: '2024-10-09T19:10:00Z',
      heights: Float32Array.of(1, 1, 0.43, NaN),
    },
    upperWind: {
      provider: 'NOAA GFS',
      time: Date.UTC(2024, 9, 9, 19),
      issuedAt: Date.UTC(2024, 9, 9, 12),
      sourceUrl: 'https://example.org',
      grid: { width: 2, height: 2, west: -84, east: -82, south: 26, north: 28 },
      levels: [plane(975, 220, 10), plane(925, 300, 20)],
    },
  }
  const off = { ...ew, cloudTops: false }
  expect(terrainProfile(volume, ew, volume.terrain!)).toEqual([0, 104])
  expect(terrainFraction(volume, 0.25, 0.75)).toBeCloseTo(-36 / 800)
  expect(terrainFraction(volume, 0.75, 0.75)).toBeCloseTo((104 - 36) / 800)
  const wind = { ...volume.upperWind!, level: 'surface' as const, u: new Float32Array(4), v: new Float32Array(4) }
  expect(windFraction(volume, wind, 0.25, 0.75)).toBeCloseTo(-26 / 800)
  expect(flightTerrain(volume, 0.75, 0.75, 0.2)).toBe('~0.1 km AGL · Not for navigation')
  const plot = renderToStaticMarkup(<SectionPlot volume={volume} settings={ew} />)
  expect(plot).toContain('NOAA ETOPO 2022')
  expect(plot).toContain('KTBW antenna')
  expect(plot).not.toContain('KTLX')
  expect(plot).toContain('y1="84"')
  expect(flightUpperWind(volume, 0.25, 0.75, 0.25)).toBe('GFS wind ~0.2 km ASL · 975–925 hPa · 43 km/h from 270°')
  expect(flightSample(volume, 0.25, 0.75, 0.25)).toBe('Radar · 26 dBZ · GOES-16 top 0.43 km ASL')
  expect(flightSample(volume, 0.25, 0.75, 0.25, true, false)).toBe('Radar here · 26 dBZ')
  expect(columnReading(volume, 3, ew).lines).toEqual(['No valid radar returns', 'GOES-16 · No retrieval'])
  expect(columnReading(volume, 2, off).lines).toEqual([
    'Column peak 45 dBZ · 0.6 km',
    '≥20 dBZ top · 0.6 km (grid limit)',
  ])
  const onPixels = sectionImage(volume, ew).rgba
  const offPixels = sectionImage(volume, off).rgba
  // 430 m ASL sits 394 m above the antenna, in the first 400 m bin.
  expect([...onPixels.slice(8, 12)]).toEqual([247, 251, 255, 255])
  expect(onPixels.slice(8, 12)).not.toEqual(offPixels.slice(8, 12))
  expect(onPixels.slice(0, 8)).toEqual(offPixels.slice(0, 8))
  const camera = { ...DEFAULT_CAMERA, flight: [0.25, 0.75, 0.25] as [number, number, number] }
  expect(flightAnnouncement(volume, camera)).toContain('GOES-16 scan')
  expect(flightAnnouncement(volume, camera, false)).not.toContain('GOES-16')
})
