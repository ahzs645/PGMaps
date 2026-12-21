/** A bounded reader for just the inner terrain and camera of a Visual Quality scene.
 * This reader loads no external assets and makes no visibility conclusions. */
import type { LngLat } from '@/lib/geo/mapSketch'
import { readPhotoSheet, type PhotoSheet } from './photoSheet'
export type Rings = LngLat[][]
export type Scene = {
  origin: { lng: number; lat: number }
  camera: {
    position: [number, number, number]
    bearingDegrees: number
    pitchDegrees: number
    verticalFovDegrees: number
  }
  terrain: { west: number; south: number; spacing: number; columns: number; rows: number; heights: (number | null)[] }
  openings: { rings: Rings }[]
}
export const sceneLimit = 32 * 1024 * 1024
const invalid = 'Choose a Visual Quality 3D scene JSON with a valid camera and an inner grid up to one million posts.'
export function readScene(text: string): Scene {
  const scene = readFieldPreview(text)
  if ('format' in scene) throw Error(invalid)
  return scene
}
export function readFieldPreview(text: string): Scene | PhotoSheet {
  if (text.length > sceneLimit) throw Error(invalid)
  const raw = JSON.parse(text)
  if (raw?.format === 'pgmaps-photo-layers') return readPhotoSheet(raw)
  if (raw?.format !== 'pgmaps-forest-scene' || raw.version !== 1 || !raw.origin || !raw.terrain || !raw.camera)
    throw Error(invalid)
  const {
    origin: { lng, lat },
    camera: { position, bearingDegrees, pitchDegrees, verticalFovDegrees },
    terrain: { west, south, spacing, columns, rows, heights },
    openings = [],
  } = raw
  if (
    !Array.isArray(position) ||
    position.length !== 3 ||
    ![lng, lat, ...position, bearingDegrees, pitchDegrees, verticalFovDegrees, west, south, spacing].every(
      Number.isFinite,
    ) ||
    Math.abs(lng) > 180 ||
    Math.abs(lat) > 90 ||
    Math.abs(pitchDegrees) > 90 ||
    verticalFovDegrees <= 0 ||
    verticalFovDegrees >= 180 ||
    ![columns, rows].every((n) => Number.isInteger(n) && n >= 2) ||
    columns * rows > 1000000 ||
    spacing <= 0 ||
    !Array.isArray(heights) ||
    heights.length !== columns * rows ||
    !heights.every((n) => n === null || Number.isFinite(n)) ||
    !Array.isArray(openings)
  )
    throw Error(invalid)
  let total = 0
  for (const v of openings) {
    if (
      !Array.isArray(v?.rings) ||
      !v.rings.every(
        (r: unknown) =>
          Array.isArray(r) &&
          r.length >= 3 &&
          r.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)) &&
          (total += r.length) <= 50000,
      )
    )
      throw Error(invalid)
  }
  return {
    origin: { lng, lat },
    camera: { position: position as Scene['camera']['position'], bearingDegrees, pitchDegrees, verticalFovDegrees },
    terrain: { west, south, spacing, columns, rows, heights },
    openings: openings.map(({ rings }) => ({ rings })),
  }
}
export function localRings(s: Scene, polygons: Rings): Rings {
  const m = (6371008.8 * Math.PI) / 180
  return polygons.map((r) =>
    r.map(([x, y]) => [(x - s.origin.lng) * m * Math.cos((s.origin.lat * Math.PI) / 180), (y - s.origin.lat) * m]),
  )
}
export function terrainMesh(s: Scene, polygons: Rings) {
  const { west, south, columns, rows, spacing, heights } = s.terrain
  const surface = new Float32Array(Math.min(130000, columns * rows * 2) * 12)
  const step = Math.max(1, Math.ceil(Math.max(columns, rows) / 240))
  let n = 0
  for (let j = 0; j < rows - 1; j += step)
    for (let i = 0; i < columns - 1; i += step) {
      const k = Math.min(i + step, columns - 1),
        l = Math.min(j + step, rows - 1)
      const a = heights[j * columns + i],
        b = heights[j * columns + k],
        c = heights[l * columns + i],
        d = heights[l * columns + k]
      if (a === null || b === null || c === null || d === null) continue
      const x = west + i * spacing,
        y = south + j * spacing,
        u = west + k * spacing,
        v = south + l * spacing
      const tint = Math.min(1, Math.max(0, 0.56 + (a - b + (c - a) * 0.5) / (step * spacing)))
      surface.set([x, y, a, tint, u, y, b, tint, x, v, c, tint, u, y, b, tint, u, v, d, tint, x, v, c, tint], n)
      n += 24
    }
  if (!n) throw Error('No continuous terrain in this grid.')
  const traces: number[] = []
  let budget = 350000
  function trace([x, y]: LngLat, [u, v]: LngLat, group: number) {
    const length = Math.ceil((Math.hypot(x - u, y - v) / spacing) * 4)
    if (!length || length > 10000) return
    budget -= length
    if (budget < 0) throw Error('Too many outlines. Use a smaller scene.')
    for (let t = 0; t < length; t++) {
      const px = x + ((u - x) * t) / length,
        py = y + ((v - y) * t) / length
      const a = (px - west) / spacing,
        b = (py - south) / spacing,
        i = Math.floor(a),
        j = Math.floor(b)
      if (i < 0 || j < 0 || i >= columns - 1 || j >= rows - 1) continue
      const index = j * columns + i
      const e = heights[index],
        f = heights[index + 1],
        g = heights[index + columns],
        h = heights[index + columns + 1]
      if (e === null || f === null || g === null || h === null) continue
      const z = (e * (1 - a + i) + f * (a - i)) * (1 - b + j) + (g * (1 - a + i) + h * (a - i)) * (b - j)
      traces.push(px, py, z + 0.45, group)
    }
  }
  for (const [group, rings] of [s.openings.flatMap((o) => o.rings), localRings(s, polygons)].entries())
    for (const ring of rings) ring.forEach((point, i) => trace(point, ring[(i + 1) % ring.length], group + 2))
  return { terrain: surface.slice(0, n), outlines: new Float32Array(traces) }
}
export function demoScene(): Scene {
  const heights = Array.from({ length: 101 * 101 }, (_, i) => {
    const x = (i % 101) - 50,
      y = Math.floor(i / 101)
    return (
      90 +
      0.8 * y +
      11 * Math.sin(0.11 * x + 0.06 * y) +
      0.008 * x * x +
      13 * Math.sin(x * 0.17 + y * 0.1) * Math.sin(y * 0.16) +
      4 * Math.sin(x * 0.32 - y * 0.52) +
      120 * Math.exp(-((y - 82) ** 2) / 120) * (0.76 + 0.22 * Math.cos(x * 0.2) + 0.1 * Math.sin(x * 0.44))
    )
  })
  return {
    origin: { lng: 0, lat: 0 },
    camera: { position: [0, 0, 159], bearingDegrees: 0, pitchDegrees: -5, verticalFovDegrees: 54 },
    terrain: { west: -500, south: 0, spacing: 10, columns: 101, rows: 101, heights },
    openings: [
      {
        rings: [
          [
            [-100, 210],
            [90, 245],
            [140, 440],
            [-40, 390],
            [-115, 315],
          ],
        ],
      },
    ],
  }
}
