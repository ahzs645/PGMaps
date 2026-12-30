import { replayPath } from '../testing/replayPath'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import { FORECAST_FIELDS, type ForecastFrame } from '../forecast/types'
import { CLOUD_REPLAY_TIME, decodeCloudReplay, MILTON_CLOUD_TIME } from '../imagery/cloudReplay'
import type { RadarVolume } from '../radar-volume/types'
import { decodeUpperWind } from '../radar-volume/upperWind'
import { satelliteVolume } from '../satellite'
import { flightAnnouncement, flightMap, flightSample, flightTerrain, flightUpperWind } from './flightOverlay'
import { DEFAULT_CAMERA, geoFraction, projection } from './projection'
import * as profile from './profile'
import { decodeSurfaceFlow } from './surfaceFlow'
import { radarCode, estimateStormVolume, stormWind, windHeightKm } from './volume'

const radar: RadarVolume = {
  site: 'KTLX',
  time: '2013-05-31T23:32:59Z',
  bounds: [-99, 34, -97, 36],
  bottomKm: 0,
  topKm: 20,
  width: 2,
  height: 2,
  depth: 2,
  data: Uint8Array.of(0, 1, radarCode(-3.5), radarCode(0), radarCode(16.5), 0, radarCode(58), 0),
}

describe('Storm flight readout', () => {
  it('converts antenna-relative height to approximate terrain clearance only with a matching DEM sample', () => {
    expect(flightTerrain(radar, 0.3, 0.75, 1.6)).toBeNull()
    const sample = vi.spyOn(profile, 'terrainMetres').mockReturnValue(510)
    try {
      expect(flightTerrain(radar, 0.3, 0.75, 1.6)).toBe('~1.5 km AGL · Not for navigation')
      expect(sample).toHaveBeenCalledWith(radar, 0.3, 0.75)
      sample.mockReturnValue(NaN)
      expect(flightTerrain(radar, 0.3, 0.75, 1.6)).toBeNull()
    } finally {
      sample.mockRestore()
    }
  })

  it('reports only the current radar cell, including weak echoes and both missing codes', () => {
    expect(flightSample(radar, 0.25, 0.25, 0.25)).toBe('Radar here · No data')
    expect(flightSample(radar, 0.75, 0.25, 0.25)).toBe('Radar here · No data')
    expect(flightSample(radar, 0.25, 0.75, 0.25)).toBe('Radar here · -3.5 dBZ')
    expect(flightSample(radar, 0.75, 0.75, 0.25)).toBe('Radar here · 0 dBZ')
    expect(flightSample(radar, 0.25, 0.25, 0.75)).toBe('Radar here · 16.5 dBZ')
    expect(flightSample(radar, 0.25, 0.75, 0.75)).toBe('Radar here · 58 dBZ')
    expect(flightSample(radar, 1, 0, 0)).toBeNull()
    expect(flightSample(radar, 0.5, 0.5, -0.1)).toBeNull()
  })

  it('keeps the same eye sample on a cell boundary while looking around', () => {
    for (const yaw of [-180, -90, 0, 60, 145]) {
      const camera = { ...DEFAULT_CAMERA, yaw, pitch: -55, flight: [0.5, 0.5, 0.75] as [number, number, number] }
      const { eye, size } = projection([89.62038397916473, 88.95606418682601, 36], camera, 840, 680)
      const [x, y, z] = eye.map((n, i) => n / size[i])
      expect([x, y, z]).toEqual(camera.flight)
      expect(flightSample(radar, x, y, z)).toBe(flightSample(radar, ...camera.flight))
    }
  })

  it('uses the GOES retrieval in the horizontal column regardless of camera height', () => {
    const satellite = {
      heights: Float32Array.of(NaN, 0, 12.3456, -1),
      cloud: new Uint8Array(8),
      startTime: radar.time,
      endTime: radar.time,
      source: 'GOES',
    }
    const volume = { ...radar, satellite }
    expect(flightSample(volume, 0.25, 0.25, 0.75)).toBeNull()
    expect(flightSample(volume, 0.75, 0.75, 0.75)).toBeNull()
    expect(flightSample(volume, 0.75, 0.25, 0.25)).toBe('Cloud top · 0.00 km ASL')
    for (const z of [0.05, 0.99]) expect(flightSample(volume, 0.25, 0.75, z)).toBe('Cloud top · 12.35 km ASL')
    const camera = { ...DEFAULT_CAMERA, flight: [0.25, 0.75, 0.5] as [number, number, number] }
    expect(flightAnnouncement(volume, camera)).not.toContain('GFS')
    expect(flightAnnouncement({ ...volume, upperWind: null }, camera)).toContain('GFS wind profile unavailable')
  })

  // At 3 km in the Pacific low, U ≈ 13.595 and V ≈ 8.943 m/s. Over Milton,
  // U ≈ 2.118 and V ≈ 39.203 m/s. Both samples sit between 700 and 500 hPa.
  it.each([
    {
      key: 'pacific',
      at: CLOUD_REPLAY_TIME,
      lng: -132,
      lat: 46.5,
      top: '2.18',
      speed: 59,
      from: 237,
      scan: '00:50',
      valid: '00:00',
    },
    {
      key: 'milton',
      at: MILTON_CLOUD_TIME,
      lng: -83.25,
      lat: 26.75,
      top: '15.83',
      speed: 141,
      from: 183,
      scan: '19:30',
      valid: '19:00',
    },
  ])(
    'pairs the $key GOES retrieval with GFS winds between local geopotential heights',
    async ({ key, at, lng, lat, top, speed, from, scan, valid }) => {
      const scans = readFileSync(replayPath(key + '-clouds.bin'))
      const frames = await decodeCloudReplay(new Response(Uint8Array.from(scans)), at)
      const grid = frames[frames.length - 1]
      const [surfaceFlow] = decodeSurfaceFlow(
        JSON.parse(readFileSync(new URL('./' + key + '-wind.json', import.meta.url)).toString()),
      )
      const file = readFileSync(replayPath(key + '-wind-profile.json.gz'))
      const upperWind = decodeUpperWind(JSON.parse(gunzipSync(file).toString()), surfaceFlow)
      const volume = satelliteVolume({ ...grid, surfaceFlow, upperWind })
      const [x, y] = geoFraction(volume, lng, lat)
      const z = 3 / volume.topKm
      expect(flightUpperWind(volume, x, y, z)).toBe(`GFS wind ~3.0 km ASL · 700–500 hPa · ${speed} km/h from ${from}°`)
      expect(flightUpperWind(volume, x, y, z, false)).toBe(`GFS wind · 700–500 hPa · ${speed} km/h`)
      expect(flightUpperWind(volume, x, y, 0)).toMatch(/^GFS wind · Outside /)
      expect(flightUpperWind({ ...radar, upperWind }, x, y, z)).toBeNull()
      expect(flightUpperWind({ ...volume, upperWind: undefined }, x, y, z)).toBeNull()
      const message = flightAnnouncement(volume, { ...DEFAULT_CAMERA, flight: [x, y, z] })
      expect(message).toContain('Cloud top · ' + top + ' km ASL')
      expect(message).toContain('GFS wind at about 3.0 km ASL')
      expect(message).toContain(scan + ' UTC')
      expect(message).toContain(valid + ' UTC')
      // A masked component at an intermediate level must break the interpolation.
      upperWind.levels.find(({ level }) => level === 700)!.v.fill(NaN)
      expect(flightUpperWind(volume, x, y, z)).toBe('GFS wind · No data')
      expect(flightSample(volume, x, y, z)).toBe('Cloud top · ' + top + ' km ASL')
    },
  )

  function forecast(level: ForecastFrame['level']): ForecastFrame {
    const missing = new Float32Array(4).fill(NaN)
    return {
      grid: { width: 2, height: 2, west: -125, east: -121, south: 50, north: 53 },
      time: 0,
      fields: Object.fromEntries(
        FORECAST_FIELDS.map((field) => [field, new Float32Array(4)]),
      ) as ForecastFrame['fields'],
      cloudLayers: { low: missing, mid: missing, high: missing },
      accumulationHours: 1,
      level,
      u: Float32Array.of(10, 0, 0, 4),
      v: Float32Array.of(0, NaN, -5, 3),
    }
  }

  it('reads the nearest standard pressure level in the native cell while arrows stay at the selected level', () => {
    const surface = forecast('surface')
    const high = forecast(200)
    const low = forecast(925)
    const mid = forecast(500)
    low.u.fill(0)
    high.v.fill(0)
    high.u.fill(-30)
    const model = estimateStormVolume(surface, undefined, [high, low, mid, surface])!
    const at = (km: number) => flightSample(model, 0.25, 0.75, km / model.topKm)
    expect(stormWind(model)?.level).toBe('surface')
    expect(stormWind(model)?.u).toBe(surface.u)
    expect(at(windHeightKm(925))).toBe('Wind · nearest 925 hPa (~0.8 km ISA) · Calm')
    expect(at(6.1)).toBe('Wind · nearest 500 hPa (~5.6 km ISA) · 36 km/h from 270°')
    expect(at(windHeightKm(200))).toBe('Wind · nearest 200 hPa (~11.8 km ISA) · 108 km/h from 90°')
    expect(flightSample(model, 0.25, 0.25, 0.35)).toBe('Wind · nearest 500 hPa (~5.6 km ISA) · 18 km/h from 0°')
    expect(flightSample(model, 0.75, 0.25, 0.35, false)).toBe('Nearest 500 hPa (~5.6 km ISA) · 18 km/h')
    // A masked component at the nearest level must stay missing even with valid wind above.
    expect(flightSample(model, 0.75, 0.75, 0.35)).toBe('Wind · nearest 500 hPa (~5.6 km ISA) · No data')
    for (const km of [0.1, 12, 16]) expect(at(km)).toBe('Wind · Outside ~0.8–11.8 km ISA')
  })

  it('excludes surface wind, shifted grids, other times and incomplete arrays from the pressure profile', () => {
    const frame = forecast('surface')
    const aloft = forecast(850)
    const model = estimateStormVolume(frame, undefined, [
      frame,
      { ...aloft, time: frame.time + 3600000 },
      { ...aloft, grid: { ...frame.grid, north: frame.grid.north + 1 } },
      { ...aloft, v: new Float32Array(3) },
    ])!
    expect(flightSample(model, 0.25, 0.75, 0.09)).toBe('Upper wind · No data')
    expect(flightSample(estimateStormVolume(aloft)!, 0.25, 0.75, 0.5)).toBe('Wind only at 850 hPa (~1.5 km ISA)')
  })

  it('updates the flight locator when changing a dry forecast between clouds and reflectivity', () => {
    const frame = forecast('surface')
    frame.fields.cloud.fill(80)
    const model = estimateStormVolume(frame)!
    const p = projection([100, 90, 16], { ...DEFAULT_CAMERA, flight: [0.5, 0.5, 0.5] }, 800, 600)
    const alphas: number[] = []
    const paint = {
      createImageData: () => ({ data: new Uint8ClampedArray(16) }),
      putImageData: (image: ImageData) => alphas.push(image.data[3]),
    }
    const draw = new Proxy({}, { get: () => () => undefined }) as CanvasRenderingContext2D
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint }) })
    try {
      flightMap(draw, p, model, 5, true)
      flightMap(draw, p, model, 5, true)
      flightMap(draw, p, model, 5, false)
      expect(alphas).toHaveLength(2)
      expect(alphas[0]).toBeGreaterThan(0)
      expect(alphas[1]).toBe(0)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('provides screen reader reports at the settled flight eye with the appropriate height reference', () => {
    const model = estimateStormVolume(forecast('surface'), { provider: 'GEM', sourceUrl: '' }, [
      forecast(925),
      forecast(500),
    ])!
    expect(flightAnnouncement(model, DEFAULT_CAMERA)).toBeNull()
    expect(flightAnnouncement(model, { ...DEFAULT_CAMERA, flight: [0.25, 0.75, 0.09], flightMix: 0.25 })).toBeNull()
    const text = flightAnnouncement(model, { ...DEFAULT_CAMERA, flight: [0.25, 0.75, 0.09] })
    expect(text).toContain('Flight at 1.4 km. Heading 338 degrees. Latitude 53.000, longitude -125.000')
    expect(text).toContain('nearest 925 hPa (about 0.8 km in the standard atmosphere)')
    expect(text).toContain('GEM')
    expect(text).toContain('UTC')
    const scan = flightAnnouncement(radar, { ...DEFAULT_CAMERA, flight: [0.25, 0.75, 0.75] })
    expect(scan).toContain('15.0 km above radar')
    expect(scan).toContain('58 dBZ')
  })
})
