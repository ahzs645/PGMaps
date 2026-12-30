import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { FORECAST_FIELDS, GFS_SOURCE, type ForecastFrame } from '../forecast/types'
import fraser from '../radar-volume/fraser.json'
import type { RadarVolume, StormSurfaceFlow } from '../radar-volume/types'
import { annotate } from './annotations'
import { stormLegend } from './legend'
import { DEFAULT_CAMERA, domainKm, projection } from './projection'
import { StormControls } from './StormControls'
import { DEFAULT_STORM_SETTINGS } from './types'
import { displaySettings, estimateStormVolume, stormWind } from './volume'
import { drawWind, sampleWind, traceWind, windLegend, windSpeedLabel } from './wind'

const field: StormSurfaceFlow = {
  provider: 'NOAA / NCEP GFS 0.25°',
  sourceUrl: 'https://noaa-gfs-bdp-pds.s3.amazonaws.com/wind.grib2',
  time: Date.UTC(2024, 9, 9, 19),
  issuedAt: Date.UTC(2024, 9, 9, 12),
  grid: { width: 2, height: 2, west: -93, east: -89, south: 25, north: 29 },
  level: 'surface',
  u: Float32Array.of(0, 8, 0, 8),
  v: Float32Array.of(8, 8, 0, 0),
  gust: Float32Array.of(40, 60, 20, 40),
}
const radar: RadarVolume = {
  site: 'TEST',
  time: '2024-10-09T19:30:00Z',
  bounds: [-92, 25, -90, 27],
  bottomKm: 0,
  topKm: 18,
  width: 5,
  height: 6,
  depth: 4,
  data: new Uint8Array(120),
  surfaceFlow: field,
}
const satellite: RadarVolume = {
  ...radar,
  site: 'GOES',
  satellite: {
    cloud: radar.data,
    heights: new Float32Array(30),
    source: 'GOES',
    startTime: radar.time,
    endTime: radar.time,
  },
}
const options = { ...DEFAULT_STORM_SETTINGS, wind: true, grid: false, places: false }
const controls = (volume: RadarVolume) =>
  renderToStaticMarkup(createElement(StormControls, { volume, settings: options, onChange: vi.fn() }))

function forecast(level: ForecastFrame['level'], precipitation: number[]) {
  const missing = new Float32Array(4).fill(NaN)
  const fields = Object.fromEntries(FORECAST_FIELDS.map((key) => [key, missing])) as ForecastFrame['fields']
  return estimateStormVolume(
    {
      ...field,
      level,
      fields: { ...fields, precipitation: Float32Array.from(precipitation), gust: field.gust! },
      cloudLayers: { low: new Float32Array(4).fill(50), mid: missing, high: missing },
      accumulationHours: 3,
    },
    { provider: 'NOAA GFS', sourceUrl: GFS_SOURCE },
  )!
}

describe('Wind on observed volumes', () => {
  it('uses geographic coordinates and north-first wind rows independently of radar dimensions or GOES pixels', () => {
    for (const volume of [radar, satellite]) {
      expect(displaySettings(volume, options).wind).toBe(true)
      expect(displaySettings(volume, { ...options, wind: false }).wind).toBe(false)
      expect(sampleWind(volume, 0, 0)).toEqual({ u: 2, v: 0, gust: 25 })
      expect(sampleWind(volume, 0.5, 1)).toEqual({ u: 4, v: 4, gust: 40 })
      expect(windSpeedLabel(sampleWind(volume, 1, 0.5)!)).toBe('23 / 40')
    }
    const wrap = { ...field, grid: { ...field.grid, west: -182, east: -178 } }
    expect(sampleWind({ ...radar, bounds: [179, 25, -179, 27], surfaceFlow: wrap }, 1, 0)).toEqual({
      u: 6,
      v: 0,
      gust: 35,
    })
  })

  it('never fills missing components, crosses either boundary, or substitutes a gust for missing wind', () => {
    const noWind = { ...radar, surfaceFlow: { ...field, u: new Float32Array(4).fill(NaN) } }
    expect(displaySettings(noWind, options).wind).toBe(false)
    expect(sampleWind(noWind, 0.5, 0.5)).toBeNull()
    const gust = { ...radar, surfaceFlow: { ...field, gust: Float32Array.of(40, NaN, 0, 0) } }
    expect(windSpeedLabel(sampleWind(gust, 0.5, 1)!)).toBe('20')
    expect(windSpeedLabel(sampleWind(gust, 0.5, 0)!)).toBe('14 / 0')
    expect(sampleWind(radar, 1.000001, 0.5)).toBeNull()
    const path = traceWind(radar, { x: 0.98, y: 0.5 }, 300)
    expect(path.length).toBeGreaterThan(1)
    expect(path.length).toBeLessThan(10)
    expect(path.every(({ x, y }) => x <= 1 && y <= 1)).toBe(true)
    const partial = { ...radar, surfaceFlow: { ...field, grid: { ...field.grid, east: -91 } } }
    expect(sampleWind(partial, 0.51, 0.5)).toBeNull()
    expect(traceWind(partial, { x: 0.49, y: 0.5 }, 600)).toHaveLength(1)
  })

  it('draws moving traces, speed and gust labels, and the model timestamp on both canvases', () => {
    const moveTo = vi.fn(),
      lineTo = vi.fn(),
      fillText = vi.fn()
    class Path {
      moveTo = moveTo
      lineTo = lineTo
    }
    const ctx = {
      ...new Path(),
      fillText,
      measureText: (s: string) => ({ width: s.length * 6 }),
      strokeText: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      fillRect: vi.fn(),
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
    } as unknown as CanvasRenderingContext2D
    vi.stubGlobal('Path2D', Path)
    try {
      for (const volume of [radar, satellite]) {
        const p = projection(domainKm(volume, 1), DEFAULT_CAMERA, 1000, 600)
        fillText.mockClear()
        lineTo.mockClear()
        expect(drawWind(ctx, p, volume, options, 0)).toBe(true)
        const first = lineTo.mock.calls[0]
        lineTo.mockClear()
        expect(drawWind(ctx, p, volume, options, 200)).toBe(true)
        expect(lineTo.mock.calls[0]).not.toEqual(first)
        const legend = stormLegend(volume, options, p, 10)
        const notes = { places: [], gridKm: 10, selected: null, attribution: '', message: '', legend }
        annotate(ctx, p, volume, options, notes)
        const text = fillText.mock.calls.map(([label]) => label)
        expect(text).toContain('10 m wind / gust · km/h')
        expect(text).toContain(field.provider + ' · 2024-10-09 19:00 UTC')
        expect(text.some((line) => /^\d+ \/ \d+$/.test(line))).toBe(true)
        expect(text).toContain(legend.title)
        // The page's own legend carries the scale and wind key, so the picture leaves them out.
        fillText.mockClear()
        annotate(ctx, p, volume, options, { ...notes, card: { right: 326, top: 480 } })
        const drawn = fillText.mock.calls.map(([label]) => label)
        for (const label of [legend.title, legend.detail, '10 m wind / gust · km/h', '20', '80'])
          expect(drawn).not.toContain(label)
        expect(fillText.mock.calls.filter(([, x, y]) => x < 326 && y > 480)).toEqual([])
      }
      const attribution = 'NOAA ETOPO 2022 · ' + fraser.credit
      const volume = { ...radar, site: 'MRMS', datum: 'asl' as const, surfaceFlow: undefined }
      const calm = { ...options, wind: false }
      for (const width of [320, 750]) {
        const p = projection(domainKm(volume, 1), DEFAULT_CAMERA, width, 360)
        fillText.mockClear()
        annotate(ctx, p, volume, calm, {
          places: [],
          gridKm: 10,
          selected: null,
          attribution,
          message: '',
          legend: stormLegend(volume, calm, p, 10),
        })
        const calls = fillText.mock.calls
        const first = calls.findIndex(([text]) => text.startsWith('NOAA ETOPO'))
        expect(first).toBeGreaterThan(0)
        expect(
          calls
            .slice(first)
            .map(([text]) => text)
            .join(' '),
        ).toBe(attribution)
        expect(calls[first][2] - Math.max(...calls.slice(0, first).map((call) => call[2]))).toBeGreaterThanOrEqual(12)
        if (width === 320) expect(calls.length - first).toBeGreaterThan(1)
      }
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('reports the separate model time, URL and optional gust, and distinguishes missing replay wind', () => {
    const satelliteControls = controls(satellite)
    expect(satelliteControls).toContain(GFS_SOURCE)
    expect(satelliteControls).not.toContain(field.sourceUrl)
    expect(satelliteControls).toContain('30 min before scan')
    expect(satelliteControls).toContain('Issued 2024-10-09 12:00 UTC')
    const analysis = controls({
      ...radar,
      surfaceFlow: {
        ...field,
        provider: 'NOAA RTMA',
        time: field.time + 3600000,
        issuedAt: undefined,
        gust: undefined,
      },
    })
    expect(analysis).toContain('30 min after scan')
    expect(analysis).not.toContain('speed / gust')
    expect(controls({ ...radar, surfaceFlow: null })).toContain('Unavailable')
    expect(controls({ ...radar, surfaceFlow: undefined })).not.toContain('Unavailable')
  })

  it('keeps the native accumulation, missing precipitation and surface gusts independent of upper-level wind', () => {
    const model = forecast(500, [NaN, 0, 0, 2])
    expect(controls(model)).toContain('3 h step')
    expect(controls(model)).toContain('Missing rates in 1 of 4 cells')
    expect(windLegend(stormWind(model)!, false).title).toBe('500 hPa wind · km/h')
    expect(sampleWind(model, 0.5, 0.5)?.gust).toBeNull()
    const cloudy = forecast('surface', [NaN, NaN, NaN, NaN])
    expect(controls(cloudy)).toContain('No precipitation rates')
    expect(sampleWind(cloudy, 0.5, 0.5)?.gust).toBe(40)
    expect(cloudy.data.some(Boolean)).toBe(false)
  })
})
