/**
 * Follow a matched camera through its shot. The camera matching solves one
 * frame against the terrain skyline. From there only the direction changes
 * from frame to frame, because everything near the horizon is kilometres
 * away. Each step first registers the strip around the ridge with the frame
 * before it, then settles the mapped ridge back onto the edge in the picture,
 * so small errors cannot add up. It stops at a cut, in dust and wherever too
 * little of the ridge is left in sight.
 */
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import { HORIZON_STEP } from '@/lib/photoMatching/wideOrientation'
import { projectDirection, type ProfilePoint } from '@/lib/photoMatching/skylineFit'

export type Grey = { width: number; height: number; data: Float32Array }
export type FollowStep = { pose: PhotoPose; seen: number; steady: number }

export function greyFrom({ width, height, data }: { width: number; height: number; data: ArrayLike<number> }): Grey {
  const out = new Float32Array(width * height)
  for (let i = 0; i < out.length; i++) out[i] = 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2]
  return { width, height, data: out }
}

// Each frame is compared with the one on either side, at the same few scales.
const softened = new WeakMap<Grey, Map<number, Grey>>()
function blurred(image: Grey, radius: number) {
  const scales = softened.get(image) ?? new Map<number, Grey>()
  softened.set(image, scales)
  const soft = scales.get(radius) ?? boxBlur(image, radius)
  scales.set(radius, soft)
  return soft
}
function boxBlur({ width, height, data }: Grey, radius: number): Grey {
  const pass = (from: Float32Array, step: number, across: number, count: number, length: number) => {
    const to = new Float32Array(from.length)
    for (let line = 0; line < count; line++) {
      const at = line * across
      let sum = from[at] * (radius + 1)
      for (let k = 1; k <= radius; k++) sum += from[at + Math.min(length - 1, k) * step]
      for (let i = 0; i < length; i++) {
        to[at + i * step] = sum / (2 * radius + 1)
        sum += from[at + Math.min(length - 1, i + radius + 1) * step] - from[at + Math.max(0, i - radius) * step]
      }
    }
    return to
  }
  return { width, height, data: pass(pass(data, 1, width, height, width), width, 1, width, height) }
}

function read({ width, height, data }: Grey, x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y)
  if (i < 0 || j < 0 || i >= width - 1 || j >= height - 1) return NaN
  const u = x - i,
    v = y - j,
    k = j * width + i
  return (data[k] * (1 - u) + data[k + 1] * u) * (1 - v) + (data[k + width] * (1 - u) + data[k + width + 1] * u) * v
}

// Zoom is the natural logarithm of the focal length, scaled like the angles.
type Turn = readonly [bearing: number, pitch: number, roll: number, zoom: number]
const still: Turn = [0, 0, 0, 0]
const degree = 180 / Math.PI
const turned = (pose: PhotoPose, [b, p, r, z]: Turn): PhotoPose => ({
  ...pose,
  bearing: (((pose.bearing + b) % 360) + 360) % 360,
  pitch: pose.pitch + p,
  roll: pose.roll + r,
  focalPx: pose.focalPx * Math.exp(z / degree),
})

type Row = { jac: number[]; error: number; weight: number }
/** One Gauss-Newton step from weighted residuals, by elimination. */
function solve(rows: Row[], damping: number): Turn | null {
  const n = rows[0]?.jac.length ?? 0
  if (!n) return null
  const m = Array.from({ length: n }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === j ? damping : 0)))
  for (const { jac, error, weight } of rows)
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) m[i][j] += weight * jac[i] * jac[j]
      m[i][n] -= weight * jac[i] * error
    }
  // The matrix is symmetric and damped, so it needs no pivoting.
  for (let i = 0; i < n; i++) {
    if (!(m[i][i] > 1e-9)) return null
    for (let k = i + 1; k < n; k++) {
      const f = m[k][i] / m[i][i]
      for (let j = i; j <= n; j++) m[k][j] -= f * m[i][j]
    }
  }
  const x = [0, 0, 0, 0]
  for (let i = n - 1; i >= 0; i--) {
    let v = m[i][n]
    for (let j = i + 1; j < n; j++) v -= m[i][j] * x[j]
    x[i] = v / m[i][i]
  }
  return x as unknown as Turn
}

const small = 0.05
type Mark = { azimuth: number; elevation: number }
type Spot = { x: number; y: number; jac: number[] }

/** Where a direction lands, and how each angle would move it. */
function spot(pose: PhotoPose, nudged: PhotoPose[], mark: Mark): Spot | null {
  const at = projectDirection(pose, mark.azimuth, mark.elevation)
  if (!at || at.x < 2 || at.y < 2 || at.x > pose.width - 3 || at.y > pose.height - 3) return null
  const jac: number[] = []
  for (const other of nudged) {
    const p = projectDirection(other, mark.azimuth, mark.elevation)
    if (!p) return null
    jac.push((p.x - at.x) / small, (p.y - at.y) / small)
  }
  return { ...at, jac }
}
const nudges = (pose: PhotoPose, zooming = false) => {
  const angles = [turned(pose, [small, 0, 0, 0]), turned(pose, [0, small, 0, 0]), turned(pose, [0, 0, small, 0])]
  return zooming ? [...angles, turned(pose, [0, 0, 0, small])] : angles
}

/** Directions on the skyline in the picture, a few pixels apart. */
function ridgeMarks(pose: PhotoPose, profile: readonly ProfilePoint[]) {
  const marks: Mark[] = []
  const degrees = Math.max(HORIZON_STEP, (degree / pose.focalPx) * 3)
  const every = Math.max(1, Math.round(degrees / HORIZON_STEP))
  for (let i = 0; i < profile.length; i += every) {
    const { azimuth, elevation } = profile[i]
    if (Math.cos(((azimuth - pose.bearing) * Math.PI) / 180) < 0.2) continue
    const at = projectDirection(pose, azimuth, elevation)
    if (at && at.x > 2 && at.y > 2 && at.x < pose.width - 3 && at.y < pose.height - 3)
      marks.push({ azimuth, elevation })
  }
  return marks
}

/** Register the strip round the ridge between two frames. */
function register(before: Grey, from: PhotoPose, after: Grey, start: PhotoPose, marks: Mark[], zooming: boolean) {
  const degrees = degree / from.focalPx
  const strip: Array<Mark & { value: number }> = []
  for (const mark of marks)
    for (const offset of [-26, -14, -7, -3, 0, 3, 7, 12]) {
      const m = { azimuth: mark.azimuth, elevation: mark.elevation - offset * degrees }
      const at = projectDirection(from, m.azimuth, m.elevation)
      const value = at ? read(before, at.x, at.y) : NaN
      if (Number.isFinite(value)) strip.push({ ...m, value })
    }
  if (strip.length < 60) return null
  let pose = start
  let match = 0
  for (const radius of [7, 3, 1, 1]) {
    const old = blurred(before, radius),
      now = blurred(after, radius)
    const values = strip.map((m) => {
      const at = projectDirection(from, m.azimuth, m.elevation)!
      return read(old, at.x, at.y)
    })
    for (let pass = 0; pass < 7; pass++) {
      const others = nudges(pose, zooming)
      const rows: Row[] = []
      const pairs: Array<[number, number, Spot, number, number]> = []
      let a = 0,
        b = 0
      strip.forEach((m, i) => {
        const at = spot(pose, others, m)
        if (!at) return
        const v = read(now, at.x, at.y)
        const gx = (read(now, at.x + 1, at.y) - read(now, at.x - 1, at.y)) / 2
        const gy = (read(now, at.x, at.y + 1) - read(now, at.x, at.y - 1)) / 2
        if (!Number.isFinite(v + gx + gy + values[i])) return
        pairs.push([values[i], v, at, gx, gy])
        a += values[i]
        b += v
      })
      if (pairs.length < 60) return null
      a /= pairs.length
      b /= pairs.length
      let aa = 0,
        bb = 0,
        ab = 0
      for (const [p, q] of pairs) {
        aa += (p - a) ** 2
        bb += (q - b) ** 2
        ab += (p - a) * (q - b)
      }
      match = ab / Math.sqrt(aa * bb + 1e-6)
      const gain = Math.min(1.5, Math.max(0.67, Math.sqrt(bb / Math.max(aa, 1e-6))))
      const scale = 6 / (1 + pass * 0.4)
      for (const [p, q, { jac }, gx, gy] of pairs) {
        const error = q - b - gain * (p - a)
        const lean = others.map((_, k) => gx * jac[2 * k] + gy * jac[2 * k + 1])
        rows.push({ jac: lean, error, weight: 1 / (1 + (error / scale) ** 2) })
      }
      const step = solve(rows, pairs.length * 0.02)
      if (!step || step.some((v) => Math.abs(v) > 12)) return null
      pose = turned(pose, step)
      if (Math.hypot(...step) < 0.002) break
    }
  }
  return { pose, match }
}

/** Bring the mapped ridge back onto the edge between land and sky. */
function settle(now: Grey, start: PhotoPose, marks: Mark[], reach: number) {
  const soft = blurred(now, 1)
  let pose = start
  let seen = 0
  for (let pass = 0; pass < 6; pass++) {
    const others = nudges(pose)
    const rows: Row[] = []
    const within = Math.max(2.5, reach / (1 + pass * 0.5))
    let looked = 0,
      found = 0
    for (const mark of marks) {
      const at = spot(pose, others, mark)
      if (!at || at.y < reach + 4 || at.y > now.height - reach - 5) continue
      looked++
      let best = 0,
        where = 0
      for (let d = -Math.ceil(reach); d <= reach; d += 0.5) {
        const y = at.y + d
        // The sky is lighter than the ridge below it.
        const edge = read(soft, at.x, y - 1.5) - read(soft, at.x, y + 1.5)
        const value = edge * (1 - 0.45 * Math.abs(d / reach))
        if (value > best) {
          best = value
          where = d
        }
      }
      if (best < 5) continue
      if (Math.abs(where) < 2) found++
      const weight = Math.min(1, best / 25) / (1 + (where / within) ** 2)
      rows.push({ jac: [at.jac[1], at.jac[3], at.jac[5]], error: -where, weight })
    }
    seen = looked ? found / looked : 0
    if (rows.length < 20) return { pose: start, seen: 0 }
    // Hold the heading more firmly: a level ridge says little about it.
    const step = solve(rows, rows.length * 0.6)
    if (!step) return { pose: start, seen: 0 }
    pose = turned(pose, step)
    if (Math.hypot(...step) < 0.002) break
  }
  return { pose, seen }
}

/** The camera in `after`, given the camera in the frame before it. */
export function followStep(
  before: Grey,
  from: PhotoPose,
  after: Grey,
  profile: readonly ProfilePoint[],
  velocity: Turn = still,
): FollowStep | null {
  const marks = ridgeMarks(from, profile)
  if (marks.length < 24) return null
  const starts = [from]
  if (Math.hypot(...velocity) > 0.3) starts.push(turned(from, velocity))
  const guesses = starts.map((start) => register(before, from, after, start, marks, false))
  const better = (a: (typeof guesses)[0], b: (typeof guesses)[0]) => (!a || (b && b.match > a.match) ? b : a)
  let best = guesses.reduce(better, null)
  // Only free the lens where turning alone leaves the pictures apart. A level
  // ridge would otherwise let it wander.
  if (!best || best.match < 0.985 || velocity[3]) {
    const zoomed = starts.map((start) => register(before, from, after, start, marks, true)).reduce(better, null)
    if (zoomed && (!best || 1 - zoomed.match < (1 - best.match) * 0.6)) best = zoomed
  }
  if (!best) return null
  const { pose, seen } = settle(after, best.pose, ridgeMarks(best.pose, profile), 5)
  return { pose, seen, steady: best.match }
}

/** Set the first camera of a shot on the edge at this picture size. */
export const followStart = (frame: Grey, pose: PhotoPose, profile: readonly ProfilePoint[]) =>
  settle(frame, pose, ridgeMarks(pose, profile), 5)

const turnBetween = (from: PhotoPose, to: PhotoPose): Turn => [
  ((((to.bearing - from.bearing + 540) % 360) + 360) % 360) - 180,
  to.pitch - from.pitch,
  to.roll - from.roll,
  degree * Math.log(to.focalPx / from.focalPx),
]

/** Hold the shot being followed. `keep` accepts the last answer, so a doubtful
 * step can be thrown away and taken again with a frame from nearer by. */
export function createFollower() {
  type Held = { frame: Grey; pose: PhotoPose; speed: Turn; time: number }
  let profile: readonly ProfilePoint[] = []
  let anchor: Held | undefined
  let held: Held | undefined
  let offered: Held | undefined
  return {
    begin(frame: Grey, pose: PhotoPose, time: number, ridge: readonly ProfilePoint[]) {
      profile = ridge
      const start = followStart(frame, pose, ridge)
      anchor = held = { frame, pose: start.pose, speed: still, time }
      offered = undefined
      return start
    },
    rewind() {
      held = anchor
      offered = undefined
    },
    step(frame: Grey, time: number, keep: boolean): FollowStep | null {
      if (keep && offered) held = offered
      offered = undefined
      if (!held) return null
      const span = time - held.time
      const drift = held.speed.map((v) => v * span) as unknown as Turn
      const found = followStep(held.frame, held.pose, frame, profile, drift)
      if (!found || !span) return null
      const speed = turnBetween(held.pose, found.pose).map((v) => v / span) as unknown as Turn
      offered = { frame, pose: found.pose, speed, time }
      return found
    },
  }
}

const every = 0.1
const closest = 0.034
/** Sharp enough for the ridge, small enough to follow without a long wait. */
export const FOLLOW_SIZE = { width: 640, height: 360 }

export type FollowPort = {
  begin: (time: number) => Promise<{ pose: PhotoPose; seen: number } | null>
  rewind: () => Promise<void>
  step: (time: number, keep: boolean) => Promise<FollowStep | null>
}

/** Every camera of the shot around one matched frame, in film order. The list
 * is empty if the ridge does not sit on that frame, as with another edit. */
export async function followShot(port: FollowPort, time: number, reach = 14, length = Infinity) {
  const start = await port.begin(time)
  if (!start || start.seen < 0.4) return { cameras: [], seen: 0 }
  // A dissolve takes the ridge away before it breaks the match.
  const enough = Math.max(0.3, start.seen * 0.6)
  const cameras = [{ time, pose: start.pose }]
  for (const way of [1, -1]) {
    await port.rewind()
    let at = time,
      pose = start.pose,
      stride = every,
      keep = false
    while (Math.abs(at - time) < reach) {
      const next = Math.round((at + way * stride) * 1000) / 1000
      if (next < 0 || next > length) break
      const found = await port.step(next, keep)
      keep = false
      const ok = !!found && found.steady >= 0.7 && found.seen >= enough
      const turn = found ? Math.hypot(...turnBetween(pose, found.pose)) : Infinity
      // A quick pan and a cut both look like a poor match. Frames from nearer
      // by settle which one it is.
      if ((!ok || turn > 4 || found.steady < 0.85) && stride / 2 >= closest) {
        stride /= 2
        continue
      }
      if (!ok) break
      at = next
      pose = found.pose
      keep = true
      stride = every
      cameras.push({ time: at, pose })
    }
  }
  return { cameras: cameras.sort((a, b) => a.time - b.time), seen: start.seen }
}
