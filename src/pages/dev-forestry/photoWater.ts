/** Match the shape of open water without assuming it is blue, dark or even ice-free. */
import type { ElevationSource } from '@/lib/forestry/terrain/terrain'
import { TIED_SCORE } from './photoCombined'
import { photoSeenBounds, WATER_RANGE_METERS, type PhotoWater } from './photoFeatures'
import { buildHitBuffer, type HitBuffer } from './photoHitBuffer'
import { normalizeBearing, type PhotoPose } from './photoPose'
import type { Rgba } from './photoViews'
import { preparePolygons } from './visibility'
import { RUNNER_UP_MIN_DEGREES } from './wideOrientation'

const WIDTH = 144
// A single straight edge can be a shadow, a clearing, or a gradual change of light across the image.
// Require opposing banks and substantial consistent contrast. These are screening rules, not confidence levels.
const MIN_CONTRAST = 0.6
const BANK_DEPTH = 8
type Angles = Pick<PhotoPose, 'bearing' | 'pitch' | 'roll'>
type Trial = Angles & { kind: PhotoWater['kind']; score: number }
export type WaterMatch =
  | { status: 'match'; kind: PhotoWater['kind']; angles: Angles }
  | { status: 'empty' | 'weak' | 'ambiguous' }

/** Average over each working pixel. Luminance and two colour differences respond independently to
 * reflected sky, silt and ice. A few levels of colour difference matter more than the same change in light. */
function channels(photo: Rgba, height: number) {
  const bands = [new Float32Array(WIDTH * height), new Float32Array(WIDTH * height), new Float32Array(WIDTH * height)]
  const scale = photo.width / WIDTH
  const scaleY = photo.height / height
  for (let y = 0; y < height; y++)
    for (let x = 0; x < WIDTH; x++) {
      let r = 0,
        g = 0,
        b = 0,
        n = 0
      for (let v = Math.floor(y * scaleY); v < Math.min(photo.height, (y + 1) * scaleY); v++)
        for (let u = Math.floor(x * scale); u < Math.min(photo.width, (x + 1) * scale); u++) {
          const i = (v * photo.width + u) * 4
          r += photo.data[i]
          g += photo.data[i + 1]
          b += photo.data[i + 2]
          n++
        }
      const i = y * WIDTH + x
      bands[0][i] = (r + 2 * g + b) / (4 * n)
      bands[1][i] = (3 * (r - b)) / n
      bands[2][i] = (3 * (2 * g - r - b)) / n
    }
  return bands
}

/** A run across a shore must meet water on one side and land on the other. Sky, missing terrain and
 * the range limit are unknown, never dry land. Keep islands and nearer ground hiding a lake. */
function shoreline(hits: HitBuffer, water: readonly PhotoWater[], bands: Float32Array[]) {
  const bounds = photoSeenBounds(hits, 0)
  if (!bounds) return null
  const polygons = preparePolygons(
    water.map((w) => w.geometry),
    bounds,
  )
  if (!polygons.partCount) return null
  const mask = new Int8Array(hits.lng.length).fill(-1)
  let wet = 0
  for (let i = 0; i < mask.length; i++) {
    if (!Number.isFinite(hits.distance[i])) continue
    const j = polygons.indexAt(hits.lng[i], hits.lat[i])
    mask[i] = j < 0 ? 0 : water[j].kind === 'lake' ? 1 : 2
    if (j >= 0) wet++
  }
  if (wet < mask.length * 0.012) return null
  const sums = [0, 0, 0],
    squares = [0, 0, 0]
  const directions = [0, 0, 0, 0]
  let count = 0,
    lakes = 0
  // Sample both sides a short way back from the mapped edge, allowing for the bank and the water level.
  // A real outline has a consistent *signed* contrast even where the shore turns back on itself.
  const sample = (i: number, step: number, direction: number) => {
    if (mask[i + step] !== 0) return
    for (let k = 1; k <= BANK_DEPTH; k++) if (mask[i - step * k] !== mask[i] || mask[i + step * (k + 1)] !== 0) return
    count++
    directions[direction]++
    if (mask[i] === 1) lakes++
    for (let c = 0; c < bands.length; c++) {
      const band = bands[c]
      let diff = 0
      for (let k = 3; k <= BANK_DEPTH; k++) diff += band[i - step * k] - band[i + step * (k + 1)]
      diff /= BANK_DEPTH - 2
      sums[c] += diff
      squares[c] += diff * diff
    }
  }
  const { width, height } = hits
  const margin = BANK_DEPTH + 1
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] <= 0) continue
    const x = i % width
    if (x >= margin && x < width - margin) {
      sample(i, 1, 0)
      sample(i, -1, 1)
    }
    if (i >= margin * width && i < (height - margin) * width) {
      sample(i, width, 2)
      sample(i, -width, 3)
    }
  }
  const [right, left, down, up] = directions
  if (count < WIDTH / 4 || Math.max(Math.min(right, left), Math.min(down, up)) < WIDTH / 12) return null
  // Mean / RMS with a noise floor. A tiny uniform gradient must not win on consistency alone.
  const score = Math.max(...sums.map((sum, c) => Math.abs(sum) / Math.sqrt(count * (squares[c] + count * 12 ** 2))))
  const kind = lakes * 2 >= count ? 'lake' : 'river'
  return { kind, score: score * Math.min(1, Math.sqrt(count / (WIDTH / 2))) } as const
}

const gap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

/** Compare all directions at the estimated tilt, including the skyline candidates at their own angles.
 * Refine distinct peaks equally, so a better-sampled first place cannot break a tie. */
export async function matchPhotoWater(
  photo: Rgba,
  terrain: ElevationSource,
  water: readonly PhotoWater[],
  cameras: readonly PhotoPose[],
  checkpoint: () => Promise<void>,
): Promise<WaterMatch> {
  if (!water.length) return { status: 'empty' }
  const base = cameras[0]
  if (!base) return { status: 'weak' }
  const bands = channels(photo, Math.round((WIDTH * base.height) / base.width))
  const trials: Trial[] = []
  const test = async ({ bearing, pitch, roll }: Angles) => {
    const pose = { ...base, bearing: normalizeBearing(bearing), pitch, roll }
    const hits = buildHitBuffer(pose, terrain, { width: WIDTH, maxMeters: WATER_RANGE_METERS })
    const result = shoreline(hits, water, bands)
    if (result) trials.push({ bearing: pose.bearing, pitch, roll, ...result })
    await checkpoint()
  }
  for (const camera of cameras) await test(camera)
  for (let bearing = 0; bearing < 360; bearing += 10) await test({ ...base, bearing })
  const peaks: Trial[] = []
  for (const t of trials.sort((a, b) => b.score - a.score)) {
    if (t.score < 0.3 || peaks.length === 3) break
    if (peaks.every((p) => gap(p.bearing, t.bearing) >= RUNNER_UP_MIN_DEGREES)) peaks.push(t)
  }
  for (const peak of peaks) {
    for (const delta of [-6, -4, -2, 2, 4, 6]) await test({ ...peak, bearing: peak.bearing + delta })
    const local = trials.filter((t) => gap(t.bearing, peak.bearing) <= 6).sort((a, b) => b.score - a.score)[0]
    for (const delta of [-1, -0.5, 0.5, 1]) await test({ ...local, bearing: local.bearing + delta })
  }
  const best = trials.sort((a, b) => b.score - a.score)[0]
  if (!best || best.score < MIN_CONTRAST) return { status: 'weak' }
  // Apply the ground comparison's tie margin at the skyline runner-up's stricter 15° separation.
  if (trials.some((t) => gap(t.bearing, best.bearing) >= RUNNER_UP_MIN_DEGREES && t.score >= best.score - TIED_SCORE))
    return { status: 'ambiguous' }
  const { bearing, pitch, roll, kind } = best
  return { status: 'match', kind, angles: { bearing, pitch, roll } }
}
