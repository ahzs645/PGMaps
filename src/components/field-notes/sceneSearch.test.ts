import { it, expect } from 'vitest'
import { candidate, searchScene } from './sceneSearch'
import { heightAt } from '@/lib/fieldNotes/alignment'
import { terrainProfile, projectDirection } from '@/pages/dev-forestry/skylineFit'
import { demoScene } from '@/lib/fieldNotes/scene'
const hit = {
  bearing: 359,
  pitch: 0,
  roll: -1,
  columns: 80,
  meanLoss: 0,
  runnerUp: null,
  ambiguous: false,
  trustworthy: true,
  fit: {
    agreement: 0.9,
    agreeing: 72,
    columns: 80,
    nudge: { bearing: 0, pitch: 0 },
    span: 0.85,
    medianErrorPx: 1,
    trustworthy: true,
  },
}
it('accepts agreement across north but rejects competing headings, ambiguous and weak results', () => {
  expect(candidate([hit, { ...hit, bearing: 1 }]).bearing).toBe(359)
  expect(() => candidate([hit, { ...hit, bearing: 170 }])).toThrow(/Several/)
  expect(() => candidate([{ ...hit, ambiguous: true }])).toThrow(/Several/)
  expect(() => candidate([{ ...hit, trustworthy: false }])).toThrow(/Weak/)
  expect(() => candidate([])).toThrow(/horizon/)
})
it('withholds suggestions for a blank sky', async () => {
  const pixels = { width: 200, height: 180, data: new Uint8ClampedArray(200 * 180 * 4).fill(255) }
  await expect(
    searchScene({ scene: demoScene(), pixels, fov: 50 }, new AbortController().signal, () => {}),
  ).rejects.toThrow(/sky/)
})

it.each([
  { offset: 50, distortion: 0 },
  { offset: 0, distortion: 0.06 },
  { offset: 0, distortion: -0.06 },
])(
  'recovers the camera and lens with offset $offset m and distortion $distortion',
  async ({ offset, distortion }) => {
    // Render a synthetic skyline from the origin. Give the search a starting
    // offset camera or a radially displaced skyline, each of which can mimic a different lens.
    const spacing = 100
    const columns = 2 * Math.floor(7000 / spacing) + 1
    const west = (-spacing * (columns - 1)) / 2
    const truePose = {
      lng: 0,
      lat: 0,
      altitudeMeters: 10,
      bearing: 12,
      pitch: 8,
      roll: 0,
      width: 820,
      height: 510,
      focalPx: 800,
      k1: 0,
      k2: 0,
    }
    const { width, height } = truePose
    const heights = Array.from({ length: columns * columns }, (_, i) => {
      const x = west + (i % columns) * spacing,
        y = west + Math.floor(i / columns) * spacing,
        d = Math.hypot(x, y),
        a = Math.atan2(x, y)
      const near = (200 + 160 * Math.sin(12 * a) + 74 * Math.sin(26 * a)) * Math.max(0, 1 - Math.abs(d - 1700) / 350)
      const far =
        (640 + 420 * Math.sin(17 * a + 0.5) + 230 * Math.cos(6 * a)) * Math.max(0, 1 - Math.abs(d - 4700) / 410)
      return Math.max(near, far)
    })
    const terrain = { west, south: west, columns, rows: columns, heights, spacing }
    const profile = terrainProfile(
      truePose,
      { elevationAt: (lng, lat) => heightAt(terrain, lng * 111320, lat * 110574) },
      { from: 0, to: 359.9, maxDistanceMeters: 10000 },
    )
    const points = profile
      .map((p) => projectDirection(truePose, p.azimuth, p.elevation))
      .filter((p) => p !== null)
      .map((p) => {
        const x = p.x - width / 2,
          y = p.y - height / 2
        const d = 1 + distortion * Math.min(1.5625, (4 * (x * x + y * y)) / (width * width + height * height))
        return { x: x * d + width / 2, y: y * d + height / 2 }
      })
      .sort((a, b) => a.x - b.x)
    const data = new Uint8ClampedArray(width * height * 4)
    for (let x = 0; x < width; x++) {
      const hi = points.findIndex((p) => p.x >= x)
      const a = points[hi - 1],
        b = points[hi],
        boundary = a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x)
      for (let y = 0; y < height; y++) {
        const c = y < boundary ? 200 : 80 + (((x * 7 + y * 13) % 5) - 2) * 10
        data.set([c, c, c, 255], (y * width + x) * 4)
      }
    }
    const fov = (360 / Math.PI) * Math.atan(height / 1600)
    const stride = offset

    const position: [number, number, number] = [stride / Math.SQRT2, -stride / Math.SQRT2, 10]
    const scene = {
      terrain,
      origin: { lng: 0, lat: 0 },
      openings: [],
      camera: { bearingDegrees: 0, pitchDegrees: 0, position, verticalFovDegrees: fov },
    }
    const result = await searchScene(
      { scene, pixels: { width, height, data }, fov, calibrate: true },
      new AbortController().signal,
      () => {},
    )
    if (offset) {
      expect(result.eye?.[0]).toBeCloseTo(0)
      expect(result.eye?.[1]).toBeCloseTo(0)
    } else expect(result.eye).toBeUndefined()
    expect(result.radial).toBeCloseTo(distortion, 3)
    expect(result.fov).toBeCloseTo(fov, 1)
    expect(Math.abs(result.bearing - truePose.bearing)).toBeLessThan(0.25)
    expect(result.agreement).toBeGreaterThan(0.95)
    expect(scene.camera.position[0]).toBeCloseTo(offset / Math.SQRT2)
  },
  30000,
)
