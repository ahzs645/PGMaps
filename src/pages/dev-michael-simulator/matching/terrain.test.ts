import { readFileSync } from 'node:fs'
import { decode } from 'fast-png'
import { indexOf, stops, type StopId } from '../core/trip'
import { projectGround } from './projectGround'
import { describe, expect, it } from 'vitest'
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import { terrainLinesAt, type Pixels, type ProfilePoint } from '@/lib/photoMatching/skylineFit'
import { createTerrainHost, searchFrame } from './terrain'
import {
  density,
  east,
  height,
  north,
  resolutionAt,
  ridgeRows,
  ridgeWidth,
  south,
  terrainElevation,
  west,
  width,
} from './terrainElevation'

// Synthetic contours, with no photograph, case file or measured position.
const camera: PhotoPose = {
  lng: (west + east) / 2,
  lat: (north + south) / 2,
  altitudeMeters: 1702,
  width: 800,
  height: 450,
  focalPx: 680,
  pitch: 0,
  roll: 0,
  bearing: 192,
  k1: 0,
  k2: 0,
}
const terrain = (twins = false): ProfilePoint[] =>
  Array.from({ length: 3600 }, (_, i) => {
    const azimuth = i / 10
    const a = azimuth % (twins ? 180 : 360)
    const peak = (center: number, span: number) => Math.exp(-(((a - center) / span) ** 2))
    return {
      azimuth,
      elevation: 1 + 4.5 * peak(24, 5) + 2 * peak(50, 11) + 2.6 * peak(64, 3) + 0.23 * Math.sin((a * Math.PI) / 6),
      distanceMeters: 18000,
    }
  })

/** An invented silhouette photographed with a different heading, tilt, roll
 * and resolution from the frame initially supplied to the matcher. */
function silhouette(profile: ProfilePoint[], twilight = false): Pixels {
  const pose = { ...camera, bearing: 42, pitch: -2, roll: 1 }
  const width = 400,
    height = 225
  const data = new Uint8ClampedArray(width * height * 4)
  const sky = twilight ? [179, 119, 90, 255] : [164, 205, 240, 255]
  const xs = Array.from({ length: width }, (_, i) => ((i + 0.5) * pose.width) / width)
  const edges = terrainLinesAt(pose, profile, xs, 0)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = edges[x].bare!
      data.set(((y + 0.5) * pose.height) / height < edge ? sky : [62, 41, 28, 255], 4 * (y * width + x))
    }
  }
  return { data, width, height }
}

describe('trip elevation and film matching', () => {
  it('reads the detailed USGS windows, preserving ground heights and blending to the overview', () => {
    const base = new Uint8ClampedArray(decode(readFileSync(new URL('../nevada.png', import.meta.url))).data)
    const png = decode(readFileSync(new URL('../ridges.png', import.meta.url)))
    expect(png).toMatchObject({ width: ridgeWidth, height: ridgeRows, depth: 16, channels: 1 })
    if (!(png.data instanceof Uint16Array)) throw Error('Expected sixteen-bit samples')
    const high = png.data
    const detailed = terrainElevation(base, high)
    const coarse = terrainElevation(base)
    const heights: [StopId, number][] = [
      ['spam', 1854],
      ['climb', 2380],
      ['crest', 2740],
      ['frozen', 2565],
      ['steering', 1859],
      ['basin', 1712],
      ['ore', 1236],
      ['playa', 1203],
      ['rice', 937],
      ['epoxy', 729],
      ['chili', 926],
      ['glow', 1859],
    ]
    for (const [id, metres] of heights) {
      const [x, y] = stops[indexOf(id)].point
      expect(detailed(x, y), id).toBeCloseTo(metres, 0)
      expect(resolutionAt(x, y, high)).toBe(id === 'glow' ? '8–10 m' : '24–31 m')
      expect(resolutionAt(x, y)).toBe('400–500 m')
    }
    for (const x of [-115.5575, -115.55749, -115.55751]) expect(detailed(x, 35.984)).toBe(coarse(x, 35.984))
    expect(() => terrainElevation(base, high.subarray(1))).toThrow(/grid/)
  })

  it('uses camera pitch for ground estimates and refuses sky or missing terrain', () => {
    const eye = { ...camera, lat: 37, lng: -117, altitudeMeters: 1100, bearing: 90, pitch: -45 }
    const grid = { at: () => 1000 }
    const hit = projectGround(eye, [50, 50], grid)!
    expect(hit.distanceMeters).toBeCloseTo(100, 1)
    expect(hit.lng).toBeGreaterThan(eye.lng)
    expect(hit.lat).toBeCloseTo(eye.lat)
    expect(projectGround({ ...eye, pitch: 30 }, [50, 50], grid)).toBeNull()
    expect(projectGround({ ...eye, altitudeMeters: 899 }, [50, 50], grid)).toBeNull()
    expect(projectGround({ ...eye, lng: east - 0.00005 }, [50, 50], grid)).toBeNull()
  })

  it('samples cell centres, the midpoint and all four edges in the same units as the scene', () => {
    const data = new Uint8ClampedArray(width * height)
    data.set([20, 40])
    data.set([60, 80], width)
    data[data.length - 1] = 101
    const at = terrainElevation(data)
    expect(at(west, north)).toBe(20 * 18 - 100)
    expect(at(west + 0.5 / density, north - 0.5 / density)).toBeCloseTo(20 * 18 - 100)
    expect(at(west + 1 / density, north - 1 / density)).toBeCloseTo(50 * 18 - 100)
    expect(at(east, south)).toBe(101 * 18 - 100)
    expect(() => terrainElevation(new Uint8ClampedArray(3))).toThrow(/grid/)
  })

  it('returns a view in the incoming aspect, and projects the ridge into original frame pixels', async () => {
    const handle = createTerrainHost()
    const pose = camera
    expect(await handle({ kind: 'view', id: 1, pose })).toMatchObject({ kind: 'error', id: 1 })
    const data = new Uint8ClampedArray(width * height).fill(100)
    expect(await handle({ kind: 'grid', data })).toBeUndefined()
    const view = await handle({ kind: 'view', id: 2, pose })
    if (view?.kind !== 'view') throw Error('No terrain view')
    expect(view.id).toBe(2)
    expect(view.model.width).toBeGreaterThanOrEqual(400)
    expect(view.model.height / view.model.width).toBeCloseTo(pose.height / pose.width, 3)
    expect(view.model.data).toHaveLength(view.model.width * view.model.height * 4)
    expect(view.ridge.at(-1)?.x).toBeGreaterThan(pose.width - 2)
    expect(view.ridge[0]?.y).toBeCloseTo(pose.height / 2 + 0.5, 0)
    expect(await handle({ kind: 'view', id: 3, pose: { ...pose, lat: south - 1 } })).toMatchObject({
      kind: 'error',
      id: 3,
    })
    expect(await handle({ kind: 'view', id: 4, pose: { ...pose, altitudeMeters: 100 } })).toMatchObject({
      kind: 'error',
      id: 4,
    })
    const result = await handle({ kind: 'search', id: 5, pose, pixels: view.model })
    expect(result).toMatchObject({ kind: 'search', id: 5, best: null, reason: expect.stringMatching(/level/) })
  })

  it('refuses a frame with no sky and a featureless horizon', async () => {
    const pixels = silhouette(terrain())
    pixels.data.fill(90)
    expect(await searchFrame(camera, pixels, terrain())).toMatchObject({
      best: null,
      line: [],
      reason: expect.stringMatching(/sky/),
    })
    expect(
      await searchFrame(
        camera,
        pixels,
        terrain().map((p) => ({ ...p, elevation: 1 })),
      ),
    ).toMatchObject({ best: null, reason: expect.stringMatching(/level/) })
  })

  it('rejects black transition frames and level colour bands with no peaks', async () => {
    const pixels = silhouette(terrain())
    pixels.data.fill(0)
    expect(await searchFrame(camera, pixels, terrain())).toMatchObject({ best: null, line: [] })
    pixels.data.fill(255, 0, 4 * pixels.width * Math.floor(pixels.height / 2))
    expect(await searchFrame(camera, pixels, terrain())).toMatchObject({ best: null, line: [] })
  })

  it('finds a sunset silhouette with a brightness reader, far from the initial heading', async () => {
    const profile = terrain()
    const result = await searchFrame(camera, silhouette(profile, true), profile)
    expect(result.best?.trustworthy).toBe(true)
    expect(result.best?.bearing).toBeCloseTo(42, 0)
    expect(result.best?.pitch).toBeCloseTo(-2, 0)
    expect(result.best?.roll).toBeCloseTo(1, 0)
    expect(result.line.at(-1)?.x).toBeGreaterThan(camera.width - 4)
  }, 30000)

  it('keeps a tie between opposite ridges ambiguous', async () => {
    const profile = terrain(true)
    const { best } = await searchFrame(camera, silhouette(profile), profile)
    expect(best?.ambiguous).toBe(true)
    expect(best?.trustworthy).toBe(false)
    expect(Math.abs(best!.bearing - best!.runnerUp!.bearing)).toBeCloseTo(180, 0)
  }, 30000)
})
