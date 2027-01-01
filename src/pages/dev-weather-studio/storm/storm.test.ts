import { describe, expect, it } from 'vitest'
import type { ForecastFrame } from '../forecast/types'
import { FORECAST_FIELDS } from '../forecast/types'
import elReno from '../radar-volume/el-reno.json'
import type { RadarVolume } from '../radar-volume/types'
import { satelliteVolume } from '../satellite'
import { probeLabel } from './annotations'
import { enterFlight, fly } from './flight'
import { hasRelief } from './ground'
import { bindNavigation } from './navigation'
import {
  clipping,
  constrainCamera,
  DEFAULT_CAMERA,
  domainKm,
  flightTransition,
  geoFraction,
  geoPosition,
  inFront,
  project,
  projection,
  screenRay,
} from './projection'
import { columnReading, sectionCaption, sectionGrid, sectionImage } from './section'
import { drawSoftware } from './software'
import { packVolume, PALETTE } from './transfer'
import { DEFAULT_STORM_SETTINGS as settings } from './types'
import {
  cellCenter,
  dbz,
  displaySettings,
  estimateStormVolume,
  pickEcho,
  radarCode,
  summarize,
  verticalScale,
  windHeightKm,
} from './volume'
import { traceWind, windVector } from './wind'

function volume(): RadarVolume {
  return {
    width: 2,
    height: 2,
    depth: 2,
    bounds: [-99, 34, -97, 36],
    bottomKm: 0,
    topKm: 4,
    site: 'KTLX',
    data: Uint8Array.of(0, 1, radarCode(40), radarCode(30), radarCode(22), radarCode(18), radarCode(37), 0),
    time: '2013-05-31T23:32:59Z',
  }
}

describe('storm geometry and interrogation', () => {
  it('keeps projected labels and ray origins in the same geographic coordinates after orbit, zoom and pan', () => {
    const size = domainKm(volume(), 2)
    expect(size[0] / size[1]).toBeCloseTo(Math.cos((35 * Math.PI) / 180))
    expect(size[2]).toBe(8)
    for (const yaw of [-135, 0, 40, 179]) {
      for (const pitch of [2, 25, 90]) {
        const p = projection(size, { yaw, pitch, zoom: 2.1, panX: -0.2, panY: 0.25 }, 720, 540)
        for (const xyz of [
          [0.1, 0.6, 0.1],
          [0, 1, 1],
          [1, 0, 0],
        ]) {
          const point = project(p, xyz[0], xyz[1], xyz[2])
          const ray = screenRay(p, point.x, point.y)
          for (let i = 0; i < 3; i++) expect(ray.origin[i] + ray.direction[i] * point.depth).toBeCloseTo(xyz[i], 9)
        }
      }
    }
  })

  it('wraps bearing, bounds the camera, and keeps missing gates distinct from negative and zero echoes', () => {
    expect(constrainCamera({ yaw: 541, pitch: -1, panX: 6, panY: -6, zoom: 0 })).toEqual({
      yaw: -179,
      pitch: 2,
      panX: 3,
      panY: -3,
      zoom: 0.5,
    })
    expect([0, 1, 2, 66, 255].map(dbz)).toEqual([null, null, -32, 0, 94.5])
    expect(summarize(volume())).toEqual({ maximum: 40, peakIndex: 2, echoTopKm: 3 })
    expect(summarize({ ...volume(), data: new Uint8Array(8).fill(1) })).toEqual({
      maximum: null,
      peakIndex: -1,
      echoTopKm: null,
    })
    const packed = packVolume(volume(), false, 0)
    expect([packed[1], packed[5], packed[9]]).toEqual([0, 0, 255])
  })

  it('picks the strongest voxel on a perspective ray and respects the active cutaway and threshold', () => {
    const v = volume()
    const p = projection([20, 20, 6], { ...DEFAULT_CAMERA, yaw: 0, pitch: 90 }, 720, 540)
    const point = project(p, ...cellCenter(v, 4))
    expect(pickEcho(v, settings, p, point.x, point.y)).toBe(4)
    expect(pickEcho(v, { ...settings, threshold: 23 }, p, point.x, point.y)).toBeNull()
    const sliced = { ...settings, section: 'level' as const, cut: 0 }
    expect(pickEcho(v, sliced, p, point.x, point.y)).toBeNull()
    expect(pickEcho(v, settings, p, 1, 1)).toBeNull()
    const other = project(p, ...cellCenter(v, 6))
    expect(pickEcho(v, settings, p, other.x, other.y)).toBe(2)
    expect(cellCenter(v, 2)).toEqual([0.25, 0.75, 0.25])
  })

  it('keeps the far side of a vertical cut and outputs the original grid cells from north or top down', () => {
    const v = volume()
    const section = { ...settings, section: 'ew' as const, cut: 100 }
    expect(clipping(v, section, projection([20, 20, 6], DEFAULT_CAMERA, 720, 540)).min[1]).toBe(0.75)
    expect(clipping(v, section, projection([20, 20, 6], { ...DEFAULT_CAMERA, yaw: 180 }, 720, 540)).max[1]).toBe(0.75)
    expect(sectionCaption(v, section)).toBe('35.50° N')
    expect(sectionCaption(v, { ...section, section: 'ns' })).toBe('97.50° W')
    expect(sectionCaption(v, { ...section, section: 'level' })).toBe('3.0 km')
    const { rgba } = sectionImage(v, section)
    expect([...rgba.slice(0, 4)]).toEqual([...PALETTE.slice(radarCode(37) * 4, radarCode(37) * 4 + 4)])
    expect(rgba[7]).toBe(0)
    expect(sectionImage(v, { ...section, section: 'level', cut: 0 }).rgba[3]).toBe(255)
  })
  it('maps section columns from west or south, and level rows from north', () => {
    const v = volume()
    const options = { ...settings, cut: 100 }
    const east = sectionGrid(v, { ...options, section: 'ew' })
    const north = sectionGrid(v, { ...options, section: 'ns' })
    const level = sectionGrid(v, { ...options, section: 'level' })
    expect([east.voxel(0, 0), east.voxel(1, 1)]).toEqual([6, 3])
    expect([north.voxel(0, 0), north.voxel(1, 1)]).toEqual([5, 3])
    expect([level.voxel(0, 0), level.voxel(1, 1)]).toEqual([6, 5])
    expect(columnReading(v, east.voxel(0, 0), options).location).toBe('35.500°, -98.500°')
  })
  it('separates the ray hit, full-column peak, and highest level meeting the display threshold', () => {
    const v = volume()
    expect(probeLabel(v, 6, settings)).toEqual([
      'Echo 37 dBZ · 3.0 km',
      'Column peak 40 dBZ · 1.0 km',
      '≥20 dBZ top · 3.0 km (grid limit)',
      '35.500°, -98.500°',
    ])
    expect(probeLabel(v, 2, settings)).toEqual(probeLabel(v, 6, settings).slice(1))
    expect(columnReading(v, 2, { ...settings, threshold: 38 }).lines[1]).toBe('≥38 dBZ top · 1.0 km')
    expect(columnReading(v, 1, settings).lines[1]).toBe('Below 20 dBZ')
    v.data[5] = 0
    expect(columnReading(v, 1, settings).lines).toEqual(['No valid radar returns'])
    v.data[5] = radarCode(-3.5)
    expect(columnReading(v, 1, settings).lines[0]).toContain('-3.5 dBZ')
  })
})

it('uses offline imagery by default and limits the USGS crop to its exact extent', () => {
  const replay = { ...volume(), bounds: elReno.grid.bounds as RadarVolume['bounds'] }
  expect(settings.imagery).toBe(false)
  expect(hasRelief(replay)).toBe(true)
  expect(hasRelief({ ...replay, bounds: [-98.47, 35.1, -97.47, 35.9] })).toBe(false)
})

function frame(width = 2): ForecastFrame {
  const missing = () => new Float32Array(2 * width).fill(NaN)
  return {
    time: Date.parse('2024-11-19T04:00Z'),
    grid: { west: -138, east: -120, south: 48, north: 56, width, height: 2 },
    level: 'surface',
    u: missing(),
    v: missing(),
    fields: Object.fromEntries(FORECAST_FIELDS.map((name) => [name, missing()])) as ForecastFrame['fields'],
    accumulationHours: 3,
    cloudLayers: { low: missing(), mid: missing(), high: missing() },
  }
}

describe('forecast reconstruction', () => {
  it('positions surface and upper-level winds in the standard atmosphere', () => {
    expect(windHeightKm('surface')).toBe(0.01)
    expect(windHeightKm(850)).toBeCloseTo(1.46, 2)
    expect(windHeightKm(500)).toBeCloseTo(5.57, 2)
    expect(windHeightKm(200)).toBeCloseTo(11.78, 2)
  })
  it('advects east and north in geographic units, correcting longitude at high latitudes', () => {
    const f = frame()
    f.fields.cloud.fill(10)
    f.u.fill(12)
    f.v.fill(0)
    const model = estimateStormVolume(f)!
    const origin = { x: 0.5, y: 0.5 }
    const [width, height] = domainKm(model, 1)
    const east = traceWind(model, origin, 1000)
    expect((east[1].x - origin.x) * width).toBeCloseTo(12)
    expect(east[1].y).toBe(origin.y)
    expect(windVector(model, 0.7, 12, 0)!.x).toBeGreaterThan(windVector(model, 0.3, 12, 0)!.x)
    f.u.fill(0)
    f.v.fill(24)
    const north = traceWind(model, origin, 1000)
    expect(north[1].x).toBe(origin.x)
    expect((north[1].y - origin.y) * height).toBeCloseTo(24)
    expect(north[north.length - 1].y).toBeLessThanOrEqual(0.75)
  })
  it('ends streamlines at a missing component even when a fast step could cross the gap', () => {
    const f = frame(5)
    f.fields.cloud.fill(10)
    f.u.fill(70)
    f.v.fill(0)
    f.v[2] = NaN
    const model = estimateStormVolume(f)!
    const east = traceWind(model, { x: 0.2, y: 0.5 }, 8000)
    expect(east).toHaveLength(1)
    expect(traceWind(model, { x: 0.5, y: 0.5 }, 10)).toHaveLength(0)
    expect(displaySettings(volume(), { ...settings, wind: true }).wind).toBe(false)
  })
  it('normalizes accumulated precipitation, flips north-first rows and expands sample bounds to cell edges', () => {
    const f = frame()
    f.fields.precipitation[0] = 3
    f.fields.precipitation[3] = 30
    const v = estimateStormVolume(f)!
    expect(v.bounds).toEqual([-147, 44, -111, 60])
    expect(columnReading(v, 1, settings).lines[0]).toContain('Est. column peak 39 dBZ')
    expect([...v.data.slice(0, 4)].map(dbz)).toEqual([null, 39, 23, null])
    expect(verticalScale(v, 2)).toBeGreaterThan(10)
    expect(v.data.slice(-4)).toEqual(new Uint8Array(4))
  })

  it('does not invent radar echoes from cloud cover and returns null if all inputs are missing', () => {
    const f = frame()
    expect(estimateStormVolume(f)).toBeNull()
    f.cloudLayers.high[1] = 100
    const v = estimateStormVolume(f)!
    expect(summarize(v).maximum).toBeNull()
    expect(v.estimate.cloud.some((x) => x > 0)).toBe(true)
    expect(v.estimate.cloud[3]).toBe(0)
    expect(packVolume(v, true, 0).some((x, i) => i % 4 === 3 && x > 0)).toBe(true)
    expect(packVolume(v, false, 0).some((x, i) => i % 4 === 3 && x > 0)).toBe(false)
  })
})

describe('fitting the volume and preserving source settings', () => {
  it('fits the full data cube at any bearing including overhead and high exaggeration', () => {
    for (const [width, height] of [
      [320, 700],
      [1600, 620],
    ]) {
      for (const pitch of [2, 24, 60, 90]) {
        for (const yaw of [-179, -93, -45, 0, 35, 89, 155]) {
          const p = projection([90, 86, 108], { ...DEFAULT_CAMERA, yaw, pitch }, width, height)
          for (const x of [0, 1])
            for (const y of [0, 1])
              for (const z of [0, 1]) {
                const pos = project(p, x, y, z)
                expect(pos.x).toBeGreaterThanOrEqual(0)
                expect(pos.x).toBeLessThanOrEqual(width)
                expect(pos.y).toBeGreaterThanOrEqual(0)
                expect(pos.y).toBeLessThanOrEqual(height)
              }
        }
      }
    }
  })

  it('uses independent appearance and cutoffs for forecasts and scans', () => {
    const f = frame()
    f.fields.cloud[2] = 90
    const model = estimateStormVolume(f)!
    const options = { ...settings, threshold: 45, forecastThreshold: 0 }
    expect(displaySettings(model, options)).toMatchObject({ style: 'cloud', threshold: 0 })
    expect(displaySettings(volume(), options)).toMatchObject({ style: 'reflectivity', threshold: 45 })
    expect(options.threshold).toBe(45)
  })

  it('requires both components at the same grid location for wind arrows', () => {
    const f = frame()
    f.fields.cloud[2] = 90
    f.u[0] = 4
    f.v[1] = 12
    const options = { ...settings, wind: true }
    expect(displaySettings(estimateStormVolume(f), options).wind).toBe(false)
    f.v[0] = 0
    expect(displaySettings(estimateStormVolume(f), options).wind).toBe(true)
  })
})

describe('flight inside the volume', () => {
  it('starts in the grid, can look up, and clips markers behind the eye', () => {
    const camera = enterFlight(volume(), settings)
    expect(camera.flight?.every((x) => x > 0 && x < 1)).toBe(true)
    expect(camera.pitch).toBeLessThan(0)
    const p = projection([100, 200, 20], { ...camera, flight: [0.5, 0.5, 0.5], yaw: 0, pitch: 0 }, 800, 500)
    expect(p.eye).toEqual([50, 100, 10])
    expect(inFront(p, project(p, 0.5, 0.25, 0.5))).toBe(false)
    expect(project(p, 0.5, 0.75, 0.5)).toMatchObject({ x: 400, y: 250 })
    expect(screenRay(p, 400, 250).origin).toEqual([0.5, 0.5, 0.5])
  })
  it('moves according to bearing, respects grid aspect ratio and bounds the eye', () => {
    const camera = constrainCamera({ ...DEFAULT_CAMERA, flight: [0.2, 0.3, 0.4], yaw: 0 })
    expect(fly(camera, [100, 200, 20], 0.2, 0.1, 0.05).flight?.[1]).toBeCloseTo(0.4)
    expect(fly({ ...camera, yaw: 90 }, [100, 200, 20], 0.3, 0, 0).flight?.[0]).toBeCloseTo(0.5)
    expect(fly(camera, [100, 200, 20], 10, -10, 10).flight).toEqual([0.01, 0.99, 0.99])
    expect(fly(DEFAULT_CAMERA, [100, 200, 20], 10, -10, 10)).toBe(DEFAULT_CAMERA)
  })
  it('blends continuously between flight bookmarks and fitted orbits', () => {
    const a = constrainCamera({ ...DEFAULT_CAMERA, flight: [0.25, 0.5, 0.75] })
    const b = constrainCamera({ ...DEFAULT_CAMERA, flight: [0.75, 0.5, 0.25] })
    expect(flightTransition(a, b, 0.5)).toEqual({ flight: [0.5, 0.5, 0.5], flightMix: 1 })
    expect(flightTransition(a, DEFAULT_CAMERA, 0.75).flightMix).toBe(0.25)
    expect(flightTransition(DEFAULT_CAMERA, DEFAULT_CAMERA, 0.5)).toEqual({})
    const p = projection([100, 100, 15], DEFAULT_CAMERA, 800, 500)
    const q = projection([100, 100, 15], { ...DEFAULT_CAMERA, ...flightTransition(DEFAULT_CAMERA, a, 0) }, 800, 500)
    expect(q).toEqual(p)
  })
})

describe('satellite cloud-top views', () => {
  const v = satelliteVolume({
    width: 2,
    height: 2,
    site: 'GOES-18',
    source: 'goes',
    sourceUrl: 'https://example.org/height.nc',
    time: '2025-06-05T12:30:00Z',
    startTime: '2025-06-05T12:30:20Z',
    endTime: '2025-06-05T12:39:50Z',
    bounds: [170, 20, -170, 35],
    heights: Float32Array.of(3500, NaN, 12_345, 5000),
  })
  it('maps antimeridian-crossing samples to the nearest wrapped longitude', () => {
    expect(geoFraction(v, -175, 31.25)).toEqual([0.75, 0.75])
    expect(geoPosition(v, 0.75, 0.75)).toEqual([-175, 31.25])
    expect(domainKm(v, 1)[0]).toBeGreaterThan(0)
    expect(sectionCaption(v, { ...settings, section: 'ns', cut: 100 })).toBe('175.00° W')
  })
  it('shows retrieved heights directly at the surface, never as dBZ or simulated precipitation', () => {
    expect(summarize(v)).toMatchObject({ maximum: null, echoTopKm: null, tops: { minimum: 3.5, count: 3 } })
    expect(summarize(v).tops?.maximum).toBeCloseTo(12.345)
    expect(displaySettings(v, { ...settings, rain: true, lightning: true, cores: true })).toMatchObject({
      rain: false,
      lightning: false,
      cores: false,
    })
    const p = projection([15, 15, 20], { ...DEFAULT_CAMERA, yaw: 0, pitch: 90 }, 800, 600)
    const hit = project(p, ...cellCenter(v, 2))
    const i = pickEcho(v, settings, p, hit.x, hit.y)
    expect(i).not.toBeNull()
    expect(probeLabel(v, i!, settings)[0]).toMatch(/Top · 12\.3\d km ASL/)
    expect(columnReading(v, 1, settings).lines).toEqual(['No valid cloud top'])
    expect(columnReading(v, 0, { ...settings, minimumTopKm: 8 }).lines).toEqual([
      'Top · 3.50 km ASL',
      'Below the minimum height',
    ])
    expect(pickEcho(v, { ...settings, minimumTopKm: 14 }, p, hit.x, hit.y)).toBeNull()
    expect(enterFlight(v, settings).pitch).toBeGreaterThan(0)
  })
  it('preserves holes and applies the same cutoff to height textures and vertical sections', () => {
    const packed = packVolume(v, false, 20, 8)
    expect(packed.some((value, i) => i % 4 === 3 && value > 0)).toBe(true)
    expect(packed.every((value, i) => Math.floor(i / 4) % 4 === 2 || value === 0)).toBe(true)
    const img = sectionImage(v, { ...settings, section: 'ew', cut: 100, minimumTopKm: 8 })
    expect(img.rgba.filter((value, i) => i % 4 === 3 && value > 0)).toHaveLength(1)
  })
})

describe('local controls and offline rendering', () => {
  it('routes flight keys locally without intercepting page controls after unmount', () => {
    const canvas = Object.assign(new EventTarget(), { clientWidth: 800, clientHeight: 600 }) as HTMLCanvasElement
    let camera = DEFAULT_CAMERA
    let probe = ''
    const release = bindNavigation(
      canvas,
      {
        getCamera: () => camera,
        setCamera: (value) => {
          camera = value
        },
      },
      (x, y) => {
        probe = x + ',' + y
      },
      () => false,
      () => {
        camera = camera.flight ? DEFAULT_CAMERA : { ...DEFAULT_CAMERA, yaw: 0, flight: [0.5, 0.5, 0.5] }
      },
      (forward, right, climb) => {
        camera = fly(camera, [20, 20, 20], forward, right, climb)
      },
    )
    const press = (key: string, repeat = false) => {
      const e = Object.assign(new Event('keydown', { cancelable: true }), { key, repeat })
      canvas.dispatchEvent(e)
      return e.defaultPrevented
    }
    expect(press('f')).toBe(true)
    press('f', true)
    press('w')
    press('e')
    press('ArrowUp')
    expect(camera.flight).toEqual([0.5, 0.525, 0.525])
    expect(camera.pitch).toBe(19)
    press('Enter')
    expect(probe).toBe('400,300')
    expect(press('Escape')).toBe(false)
    expect(press(']')).toBe(false)
    press('Home')
    expect(camera).toBe(DEFAULT_CAMERA)
    release()
    expect(press('f')).toBe(false)
  })

  it('retains visible data and threshold filtering without WebGL', () => {
    const v = volume()
    const canvas = {
      width: 64,
      height: 48,
      getContext: () => ({
        createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: (image: ImageData) => {
          pixels = image.data
        },
      }),
    } as unknown as HTMLCanvasElement
    let pixels: Uint8ClampedArray
    const render = (threshold: number) => {
      drawSoftware(canvas, {
        volume: v,
        settings: { ...settings, grid: false, threshold },
        projection: projection([10, 10, 4], DEFAULT_CAMERA, 64, 48),
        image: null,
        gridKm: 1,
        interactive: false,
      })
      return pixels
    }
    const visible = render(10)
    const hidden = render(70)
    expect(visible[3]).toBe(255)
    expect(visible.some((value, i) => value !== hidden[i])).toBe(true)
  })
})
