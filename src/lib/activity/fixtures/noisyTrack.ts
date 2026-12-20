/**
 * A simulated hike as Field's journal would hold it, for tests: a phone reporting every 3 s with GPS error that
 * wanders slowly (an AR(1) process, as real receiver error does) plus a little white noise, altitude error
 * larger than horizontal, a few fixes with a poor vertical accuracy and a jump, filtered by the default fix
 * policy (25 m, 5 m apart). Seeded, so every run is the same.
 */
import type { ActivitySample } from '../trackStats'

export type Leg = { kind: 'walk'; metres: number; speed: number; climb: number } | { kind: 'stop'; seconds: number }

export interface NoisyTrackOptions {
  seed?: number
  start?: number
  /** Seconds before the first fix. */
  firstFixAfterS?: number
  legs: Leg[]
  /** Raw fix indices that jump this many metres north. */
  jumps?: number[]
  /** Raw fix index ranges whose altitude is off by 45 m with a vertical accuracy of 40 m. */
  badAltitudes?: [number, number][]
  /** Keep every raw fix (no 5 m step), as an imported watch file would. */
  everyFix?: boolean
}

function random(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const M_PER_DEG_LAT = 111_195

export function noisyTrack(options: NoisyTrackOptions) {
  const next = random(options.seed ?? 1)
  const gauss = () => Math.sqrt(-2 * Math.log(next() || 1e-12)) * Math.cos(2 * Math.PI * next())
  const start = options.start ?? Date.parse('2026-07-01T16:00:00Z')
  const lat0 = 53.91
  const lon0 = -122.75
  const mPerDegLon = M_PER_DEG_LAT * Math.cos((lat0 * Math.PI) / 180)
  // Truth along the way: east metres, ground elevation, time.
  const truth: { t: number; x: number; z: number }[] = []
  let t = 0
  let x = 0
  let z = 700
  truth.push({ t, x, z })
  for (const leg of options.legs) {
    if (leg.kind === 'stop') {
      t += leg.seconds
      truth.push({ t, x, z })
      continue
    }
    const seconds = leg.metres / leg.speed
    t += seconds
    x += leg.metres
    z += leg.climb
    truth.push({ t, x, z })
  }
  const at = (s: number) => {
    let i = 0
    while (i < truth.length - 2 && truth[i + 1].t < s) i++
    const a = truth[i]
    const b = truth[i + 1] ?? a
    const f = b.t > a.t ? Math.min(1, Math.max(0, (s - a.t) / (b.t - a.t))) : 0
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f }
  }
  const raw: ActivitySample[] = []
  const ground: number[] = []
  let ex = 0
  let ey = 0
  let ez = 0
  const rho = 0.95
  const rhoZ = 0.98
  let index = 0
  for (let s = options.firstFixAfterS ?? 0; s <= t; s += 3, index++) {
    ex = rho * ex + Math.sqrt(1 - rho * rho) * 3 * gauss()
    ey = rho * ey + Math.sqrt(1 - rho * rho) * 3 * gauss()
    ez = rhoZ * ez + Math.sqrt(1 - rhoZ * rhoZ) * 5 * gauss()
    const p = at(s)
    const jump = options.jumps?.includes(index) ? 400 : 0
    const bad = options.badAltitudes?.some(([a, b]) => index >= a && index <= b)
    raw.push({
      t: start + Math.round(s * 1000),
      lon: lon0 + (p.x + ex + 0.5 * gauss()) / mPerDegLon,
      lat: lat0 + (ey + 0.5 * gauss() + jump) / M_PER_DEG_LAT,
      accuracy: 5 + Math.abs(gauss()) * 2,
      altitude: p.z + ez + 1.5 * gauss() + (bad ? 45 : 0),
      altitudeAccuracy: bad ? 40 : 6 + Math.abs(gauss()) * 2,
    })
    ground.push(p.z)
  }
  // The default policy: a fix at least 5 m from the last kept one.
  const samples: ActivitySample[] = []
  const elevations: number[] = []
  raw.forEach((fix, i) => {
    const last = samples.at(-1)
    const metres = last ? Math.hypot((fix.lon - last.lon) * mPerDegLon, (fix.lat - last.lat) * M_PER_DEG_LAT) : Infinity
    if (options.everyFix || metres >= 5) {
      samples.push(fix)
      elevations.push(ground[i])
    }
  })
  return { samples, dem: elevations, start, end: start + Math.round(t * 1000), seconds: t }
}

/** The hike most tests use: 3 km up 300 m, a 10-minute stop, 1.5 km along, 3 km down 300 m. */
export const HIKE: Leg[] = [
  { kind: 'walk', metres: 3000, speed: 1.1, climb: 300 },
  { kind: 'stop', seconds: 600 },
  { kind: 'walk', metres: 1500, speed: 1.4, climb: 0 },
  { kind: 'walk', metres: 3000, speed: 1.3, climb: -300 },
]
export const HIKE_MOVING_S = 3000 / 1.1 + 1500 / 1.4 + 3000 / 1.3
