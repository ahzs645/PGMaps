import { describe, expect, it } from 'vitest'
import { FORECAST_FIELDS, type ForecastFrame } from '../forecast/types'
import { sampleField, sampleWind, windSpeedKmh } from '../forecast/sample'
import { forecastDisplay } from '../forecast/display'
import { displayContours, pressureCenters, pressureContours } from './pressure'
import { visibleExtremes } from './extremes'
import { paintField } from './raster'
import { DEFAULT_FIELD_SETTINGS, fieldColor, fieldLegend } from './scales'
import { weatherAnnotations } from './annotations'
import { inverseNorthing, mercatorNorthing, projectLine, type FieldView } from './view'
import { displace, windAt, windBarb } from './wind'
import { windTrails } from './particles'

const grid = { west: -130, east: -128, north: 52, south: 50, width: 3, height: 3 }
const view: FieldView = {
  bounds: grid,
  width: 200,
  height: 200,
  degreesPerPixel: 0.01,
  cities: [],
  project: (lng, lat) => ({ x: (lng - grid.west) * 100, y: (grid.north - lat) * 100 }),
}

function frame(u: number, v: number): ForecastFrame {
  const values = new Float32Array(9).fill(NaN)
  const fields = Object.fromEntries(FORECAST_FIELDS.map((field) => [field, values])) as ForecastFrame['fields']
  return {
    grid,
    level: 'surface',
    time: 0,
    accumulationHours: 3,
    u: new Float32Array(9).fill(u),
    v: new Float32Array(9).fill(v),
    fields,
    cloudLayers: { low: values, mid: values, high: values },
  }
}

describe('weather field display scales', () => {
  it('places extremes at visible samples only, preferring ties at the map centre', () => {
    const data = frame(0, 0)
    data.fields.temperature = Float32Array.of(-10, 20, 25, NaN, 20, 5, 15, 18, 17)
    expect(visibleExtremes(data, 'temperature', view)).toMatchObject([
      { kind: 'Max', value: 25, x: 200, y: 0 },
      { kind: 'Min', value: -10, x: 0, y: 0 },
    ])
    expect(visibleExtremes(data, 'temperature', { ...view, width: 180 })[0]).toMatchObject({
      value: 20,
      x: 100,
      y: 100,
    })
    expect(visibleExtremes(data, 'rain', view)).toEqual([])
    data.fields.rain = new Float32Array(9)
    expect(visibleExtremes(data, 'rain', view)).toEqual([])
    data.fields.rain[1] = 10
    expect(visibleExtremes(data, 'rain', view)).toMatchObject([{ kind: 'Max', value: 10 }])
  })
  it('omits the legend for overlay-only maps', () => {
    expect(fieldLegend('none')).toBeNull()
  })

  it('keeps the IVT scale fixed and marks its strongest visible column, separate from rainfall', () => {
    const data = frame(10, 0)
    data.fields.ivt = Float32Array.of(NaN, 250, 1250, 10, 850, 750, 400, 900, 30)
    data.fields.rain = Float32Array.of(150, 5, 2, 3, 3, 0, 1, 0, 0)
    expect(fieldLegend('ivt')!.unit).toBe('kg/(m·s)')
    expect(fieldLegend('ivt')!.ticks.map(({ value }) => value)).toEqual([0, 250, 500, 750, 1000, 1250, 1500])
    expect(visibleExtremes(data, 'ivt', view)).toMatchObject([{ kind: 'Max', value: 1250, x: 200, y: 0 }])
    expect(visibleExtremes(data, 'ivt', { ...view, width: 180 })).toMatchObject([{ kind: 'Max', value: 900 }])
    expect(visibleExtremes(data, 'rain', view)).toMatchObject([{ kind: 'Max', value: 150, x: 0, y: 0 }])
  })

  it('allows just the IVT outlines at zero opacity while other hidden fields remain off', () => {
    const settings = { ...DEFAULT_FIELD_SETTINGS, scalar: 'ivt' as const, opacity: 0 }
    expect(forecastDisplay(null, null, settings).fields.scalar).toBe('ivt')
    expect(forecastDisplay(null, null, { ...settings, rivers: false }).fields.scalar).toBe('none')
    expect(forecastDisplay(null, null, { ...settings, scalar: 'rain' }).fields.scalar).toBe('none')
  })

  it('distinguishes upper-air temperatures while retaining surface colours', () => {
    const temperature = fieldColor('temperature')
    expect(fieldLegend('temperature')!.ticks[0].value).toBe(-80)
    expect(new Set([-75, -65, -61, -55, -50].map(temperature)).size).toBe(5)
    for (const value of [-40, 0, 20]) {
      expect(temperature(value)).toBe(fieldColor('apparent')(value))
    }
  })

  it.each(FORECAST_FIELDS)('keeps the %s thresholds and strong colours on a light map', (field) => {
    const dark = fieldLegend(field)!
    const light = fieldLegend(field, true)!
    expect(light.stops.map(({ value }) => value)).toEqual(dark.stops.map(({ value }) => value))
    expect(light.stops.slice(4)).toEqual(dark.stops.slice(4))
    expect(light.ticks.map(({ position }) => position)).toEqual(dark.ticks.map(({ position }) => position))
  })

  it.each(FORECAST_FIELDS)('keeps %s legend stops and raster colours consistent across frames', (field) => {
    const legend = fieldLegend(field)!
    const pixel = fieldColor(field)
    expect(legend.ticks[0].position).toBe(0)
    expect(legend.ticks[legend.ticks.length - 1].position).toBe(100)
    expect(pixel(NaN)).toBe(0)
    for (const { value, position, color } of legend.stops) {
      expect(legend.gradient).toContain(`${color} ${position}%`)
      const channels = new Uint8Array(Uint32Array.of(pixel(value)).buffer)
      const expected = color
        .slice(1)
        .match(/../g)!
        .map((channel) => Number.parseInt(channel, 16))
      if (expected[3] === 0) expect(channels[3]).toBe(0)
      else for (const [i, channel] of expected.entries()) expect(Math.abs(channels[i] - channel)).toBeLessThan(6)
    }
  })

  it('matches the probe at every pixel, including an exact grid line beside missing cells', () => {
    const rect = { ...grid, width: 5, south: -60, north: 60 }
    const values = Float32Array.of(NaN, 3, 8, 7, 9, 2, 3, 5, 11, 9, 3, 4, NaN, 14, 7)
    const color = (value: number) => Math.round(value * 10000)
    for (const [width, height] of [
      [11, 9],
      [4, 1],
      [20, 2],
    ]) {
      const pixels = new Uint32Array(width * height)
      paintField(rect, values, color, width, height, pixels)
      const north = mercatorNorthing(rect.north)
      for (let y = 0; y < height; y++) {
        const lat = inverseNorthing(north * (1 - (2 * (y + 0.5)) / height))
        for (let x = 0; x < width; x++) {
          const lng = rect.west + ((x + 0.5) * (rect.east - rect.west)) / width
          const value = sampleField(rect, values, lng, lat)
          expect(pixels[y * width + x]).toBe(Number.isFinite(value) ? color(value) : 0)
        }
      }
    }
  })

  it('resamples in projected space, preserving gaps and interpolating values before colouring', () => {
    const values = Float32Array.of(80, 80, 0, 0)
    const rect = { ...grid, width: 2, height: 2, north: 80, south: 0 }
    const pixels = new Uint32Array(1)
    paintField(rect, values, fieldColor('humidity'), 1, 1, pixels)
    const middle = inverseNorthing(mercatorNorthing(80) / 2)
    expect(middle).toBeCloseTo(57.045, 2)
    expect(pixels[0]).toBe(fieldColor('humidity')(middle))
    values[2] = NaN
    paintField(rect, values, () => 125, 1, 1, pixels)
    expect(pixels[0]).toBe(0)
  })

  it('drops trigonometric roundoff when opposite compass bearings cancel', () => {
    const data = frame(0, -10)
    data.u[1] = -10 * Math.sin(Math.PI)
    data.v[1] = 10
    expect(sampleWind(data, -129.5, 52)).toEqual({ u: 0, v: 0 })
    expect(sampleWind(data, -129.55, 52)!.v).toBeCloseTo(-1)
  })

  it('colours the magnitude after vector interpolation on both axes, including calm and masked areas', () => {
    const rect = { ...grid, north: 60, south: -60, width: 4, height: 3 }
    const frame = {
      grid: rect,
      u: Float32Array.of(3, 3, -3, 3, 0, 10, -10, 7, 3, -3, 3, 3),
      v: Float32Array.of(4, 4, -4, NaN, 0, 0, 0, 1, 2, NaN, 0, 3),
    }
    // Reserve transparent black for missing pixels, separate from calm.
    const color = (speed: number) => 1 + Math.round(speed * 1000)
    const width = 15
    const height = 9
    const pixels = new Uint32Array(width * height)
    paintField(rect, frame, color, width, height, pixels)
    expect(pixels[4 * width + 7]).toBe(color(0))
    expect(pixels[width - 1]).toBe(0)
    const north = mercatorNorthing(rect.north)
    for (let y = 0; y < height; y++) {
      const lat = inverseNorthing(north * (1 - (2 * (y + 0.5)) / height))
      for (let x = 0; x < width; x++) {
        const lng = rect.west + ((x + 0.5) * (rect.east - rect.west)) / width
        const vector = sampleWind(frame, lng, lat)
        expect(pixels[y * width + x]).toBe(vector ? color(windSpeedKmh(vector.u, vector.v)) : 0)
      }
    }
  })
})

describe('pressure analysis', () => {
  it('shows signed extrema on a centred anomaly scale while retaining absolute isobars', () => {
    const data = frame(10, 4)
    data.fields.pressure = Float32Array.of(1012, 1011, 1012, 1010, 1000, 1012, 1012, 1011, 1012)
    data.fields.pressureAnomaly = Float32Array.of(2, 1, 3, 0, -10, 2, 3, 2, 5)
    expect(fieldLegend('pressureAnomaly')!.ticks[3]).toMatchObject({ value: 0, position: 50 })
    expect(visibleExtremes(data, 'pressureAnomaly', view)).toMatchObject([
      { kind: 'Max', value: 5 },
      { kind: 'Min', value: -10 },
    ])
    const analysis = weatherAnnotations(data, { ...DEFAULT_FIELD_SETTINGS, scalar: 'pressureAnomaly' })
    expect(analysis.contours?.map((contour) => contour.value)).toContain(1004)
  })

  it('reuses pressure geometry across height changes and drops it when the grid or values change', () => {
    const data = frame(10, 4)
    data.fields.pressure = Float32Array.of(1012, 1011, 1012, 1010, 1000, 1012, 1012, 1011, 1012)
    const settings = DEFAULT_FIELD_SETTINGS
    const surface = weatherAnnotations(data, settings)
    const aloft = weatherAnnotations({ ...data, level: 850 }, settings, surface)
    expect(aloft.contours).toBe(surface.contours)
    expect(aloft.centers).toBe(surface.centers)
    const sparse = weatherAnnotations(data, { ...settings, interval: 8 }, aloft)
    expect(sparse.contours).not.toBe(surface.contours)
    expect(sparse.centers).toBe(surface.centers)
    const shifted = weatherAnnotations({ ...data, grid: { ...grid, north: 53 } }, settings, surface)
    expect(shifted.contours).not.toBe(surface.contours)
    const empty = weatherAnnotations(frame(0, 0), settings, surface)
    expect(empty.contours).toEqual([])
    expect(empty.centers).toEqual([])
  })

  it('clips long isobars to a zoomed viewport and splits off-screen gaps', () => {
    const paths = projectLine(view, [
      [-131, 51],
      [-127, 51],
      [-127, 53],
      [-129, 53],
      [-129, 51],
    ])
    expect(paths).toEqual([
      [
        { x: 0, y: 100 },
        { x: 200, y: 100 },
      ],
      [
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ],
    ])
  })
  it('tracks the probe pressure inside large live cells, without crossing missing observations', () => {
    const pressure = Float32Array.of(998, 998, NaN, 998, 1006, NaN, NaN, NaN, NaN)
    const paths = displayContours(grid, pressure, 4)
    expect(paths.map((path) => path.value)).toEqual([1000, 1004])
    for (const { value, points } of paths) {
      expect(points.length).toBeGreaterThan(3)
      for (const [lng, lat] of points) {
        expect(lng).toBeLessThanOrEqual(-129)
        expect(lat).toBeGreaterThanOrEqual(51)
        expect(sampleField(grid, pressure, lng, lat)).toBeCloseTo(value, 3)
      }
    }
  })
  it('joins open contours across cells without drawing a border along the extent', () => {
    const pressure = Float32Array.of(998, 1002, 1006, 998, 1002, 1006, 998, 1002, 1006)
    expect(pressureContours(grid, pressure, 4)).toEqual([
      {
        value: 1000,
        points: [
          [-129.5, 52],
          [-129.5, 51],
          [-129.5, 50],
        ],
      },
      {
        value: 1004,
        points: [
          [-128.5, 52],
          [-128.5, 51],
          [-128.5, 50],
        ],
      },
    ])
    pressure[4] = NaN
    expect(pressureContours(grid, pressure, 4)).toEqual([])
    pressure[4] = 1e30
    expect(pressureContours(grid, pressure, 4)).toEqual([])
    expect(pressureContours(grid, pressure, 0)).toEqual([])
  })

  it('resolves saddles according to which diagonal connects through the bilinear surface', () => {
    const cell = { ...grid, width: 2, height: 2 }
    const pressure = Float32Array.of(1002, 999, 999, 1002)
    const paths = pressureContours(cell, pressure, 4)
    expect(paths).toHaveLength(2)
    expect(paths[0].points[0][1]).toBe(grid.north)
    expect(paths[0].points[1][0]).toBe(grid.east)
    expect(paths[1].points[0][1]).toBe(grid.south)
    expect(paths[1].points[1][0]).toBe(grid.west)
  })

  it('reports only closed extrema with at least 2 hPa of relief, outside masked cells', () => {
    const pressure = new Float32Array(9).fill(1007)
    const candidates = () => pressureCenters(grid, pressure)
    pressure[4] = 1000
    expect(candidates()).toEqual([{ value: 1000, kind: 'L', position: [-129, 51] }])
    const loop = pressureContours(grid, pressure, 4)[0].points
    expect(loop[0]).toEqual(loop[loop.length - 1])
    pressure[4] = 1011
    expect(candidates()).toEqual([{ value: 1011, kind: 'H', position: [-129, 51] }])
    pressure[0] = NaN
    expect(candidates()).toEqual([])
    pressure[0] = 1007
    pressure[4] = 1006
    expect(candidates()).toEqual([])
    pressure[4] = 1007
    expect(candidates()).toEqual([])
  })
})

describe('wind display', () => {
  it('uses the supplied components, preserves gaps and compensates for longitude convergence', () => {
    const data = frame(10, 4)
    data.u[0] = 0
    expect(windAt(data, -129.5, 51.5)).toEqual({ u: 7.5, v: 4 })
    data.v[0] = NaN
    expect(windAt(data, -129.5, 51.5)).toBeNull()
    expect(windAt(data, -129, 51)).toEqual({ u: 10, v: 4 })
    expect(displace(0, 60, { u: 10, v: 4 }, 0.1).lng).toBeCloseTo(2)
    expect(displace(0, 60, { u: 10, v: 4 }, 0.1).lat).toBeCloseTo(60.4)
  })

  it('rounds station plots to the nearest 5 knots before separating pennants and feathers', () => {
    expect(windBarb(1).knots).toBe(0)
    expect(windBarb(12.9)).toEqual({ knots: 25, flags: 0, full: 2, half: true })
    expect(windBarb(47)).toEqual({ knots: 90, flags: 1, full: 4, half: false })
    expect(windBarb(54)).toEqual({ knots: 105, flags: 2, full: 0, half: true })
  })

  it('moves particle heads with the ground, fills new edges and clears outside the grid', () => {
    function pan(x: number): FieldView {
      return {
        ...view,
        width: 150,
        flat: true,
        bounds: {
          ...grid,
          west: Math.max(grid.west, grid.west + x / 100),
          east: Math.min(grid.east, grid.west + (x + 150) / 100),
        },
        project: (lng, lat) => ({ x: (lng - grid.west) * 100 - x, y: (grid.north - lat) * 100 }),
      }
    }
    const heads: number[] = []
    let pass = 0
    const ctx = {
      clearRect() {
        heads.length = 0
        pass = 0
      },
      beginPath() {
        pass++
      },
      stroke() {},
      save() {},
      restore() {},
      lineTo() {},
      moveTo(x: number) {
        if (pass === 3) heads.push(Math.round(x * 1000))
      },
    } as unknown as CanvasRenderingContext2D
    const draw = windTrails(pan(0), frame(10, 0), 2, 1)
    draw(ctx, 0)
    const initial = new Set(heads)
    draw(ctx, 0, 0, pan(20))
    const overlap = heads.filter((x) => x < 130000)
    expect(heads.length).toBeGreaterThan(overlap.length)
    expect(overlap.filter((x) => initial.has(x + 20000)).length).toBeGreaterThan(overlap.length * 0.5)
    expect(draw(ctx, 0, 0, pan(220))).toBe(false)
    expect(heads).toEqual([])
    expect(draw(ctx, 0, 0, pan(0))).toBe(true)
    expect(heads.length).toBeGreaterThan(20)
  })

  it('adjusts wind contrast only where a sufficiently opaque cloud field is present', () => {
    function colours(cloud: number, opacity: number) {
      const strokes: string[] = []
      const ctx = {
        beginPath() {},
        clearRect() {},
        stroke() {},
        save() {},
        restore() {},
        moveTo() {},
        lineTo() {},
        set strokeStyle(value: string) {
          strokes.push(value)
        },
      } as unknown as CanvasRenderingContext2D
      const data = frame(10, 0)
      data.fields.cloud = new Float32Array(9).fill(cloud)
      windTrails(view, data, 1, 1)(ctx, 0, opacity)
      return strokes
    }
    const clear = colours(0, 1)
    expect(clear).toHaveLength(3)
    expect(colours(100, 1)).not.toEqual(clear)
    expect(colours(100, 0.25)).toEqual(clear)
    expect(colours(NaN, 1)).toEqual(clear)
  })

  it('stops fast streamlines before a missing band narrower than one animation step', () => {
    const data = frame(85, 0)
    data.grid = { ...grid, width: 21 }
    data.u = new Float32Array(63).fill(85)
    data.v = new Float32Array(63)
    for (let i = 10; i < 63; i += 21) data.u[i] = NaN
    let start = 0
    const segments: number[][] = []
    const ctx = {
      beginPath() {},
      clearRect() {},
      stroke() {},
      save() {},
      restore() {},
      moveTo(x: number) {
        start = x
      },
      lineTo(x: number) {
        segments.push([start, x])
        start = x
      },
    } as unknown as CanvasRenderingContext2D
    const draw = windTrails(view, data, 1, 3)
    draw(ctx, 0)
    draw(ctx, 1 / 30)
    expect(segments.length).toBeGreaterThan(0)
    expect(segments.every(([x1, x2]) => x1 < 100 === x2 < 100)).toBe(true)
  })

  it('draws tapered streamlines along the current frame and clears the path for a missing wind field', () => {
    const streaks = (u: number, density = 1, speed = 1) => {
      let start = 0
      const paths: number[] = []
      const ctx = {
        beginPath() {},
        clearRect() {
          paths.length = 0
        },
        stroke() {},
        save() {},
        restore() {},
        moveTo(x: number) {
          start = x
        },
        lineTo(x: number) {
          paths.push(start - x)
          start = x
        },
      } as unknown as CanvasRenderingContext2D
      const draw = windTrails(view, frame(u, 0), density, speed)
      expect(draw(ctx, 0)).toBe(Number.isFinite(u) && u !== 0)
      draw(ctx, 1 / 30)
      return paths
    }
    const east = streaks(5)
    expect(east.length).toBeGreaterThan(0)
    expect(east.every((length) => length > 0)).toBe(true)
    const west = streaks(-5)
    expect(west.length).toBeGreaterThan(0)
    expect(west.every((length) => length < 0)).toBe(true)
    expect(streaks(5, 2).length).toBeGreaterThan(east.length)
    expect(streaks(5, 1, 2)[0]).toBeCloseTo(east[0] * 2)
    expect(streaks(NaN)).toEqual([])
    expect(streaks(0)).toEqual([])
  })
})
