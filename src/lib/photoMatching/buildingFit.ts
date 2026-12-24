import { type BuildingMesh, buildingProfile } from './buildingProfile'
import { believableSkyline, readPhotoSkyline, SKYLINE_READERS, type Pixels } from './skylineFit'
import { refineAngles } from './refineAngles'
import type { ExifReading } from './exifPose'

export type Eye = [number, number, number]
export type BuildingSearch = {
  mesh: BuildingMesh
  eye: Eye
  pixels: Pixels
  exif: ExifReading
  picked: boolean
  survey?: Eye[]
  seed?: { bearing: number; hfov: number }
}
export type BuildingView = {
  eye: Eye
  bearing: number
  pitch: number
  roll: number
  hfov: number
  matched: number
  columns: number
  error: number
  /** The search's own score, one scale within one search: whether two views tie (`settled.ts`). */
  value?: number
}
type Profile = ReturnType<ReturnType<typeof buildingProfile>['panorama']>
const rad = Math.PI / 180
const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
const columns = 64

// The visual-quality readers can disagree in blue glass, clouds or trees.
// Score all credible sky boundaries against the same long, straight
// facade edges as well, so a break in cloud alone cannot pick the camera.
function evidence(pixels: Pixels) {
  const { data, width: w, height: h } = pixels
  if (Math.min(w, h) < 40) return
  const lines = SKYLINE_READERS.map((reader) => readPhotoSkyline(pixels, reader, columns)).filter(
    (l) => l.filter(Boolean).length >= 12 && believableSkyline(pixels, l),
  )
  if (!lines.length) return
  const luma = new Float32Array(w * h),
    horizontal = new Float32Array(w * h),
    vertical = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) luma[i] = 0.3 * data[4 * i] + 0.59 * data[4 * i + 1] + 0.11 * data[4 * i + 2]
  const r = Math.max(1, Math.round(w / 260))
  for (let y = r; y < h - r; y++)
    for (let x = r; x < w - r; x++) {
      const i = y * w + x
      const gx = Math.abs(luma[i + r] - luma[i - r]),
        gy = Math.abs(luma[i + r * w] - luma[i - r * w])
      horizontal[i] = clamp((gy - 0.55 * gx - 5) / 45, 0, 1)
      vertical[i] = clamp((gx - 0.55 * gy - 5) / 45, 0, 1)
    }
  // A short distance transform tolerates a fascia or a railing beside the
  // actual slab edge. Decay with distance normal to the expected line.
  const decay = Math.exp(-1 / Math.max(2, w * 0.012))
  for (let i = w; i < w * h; i++) {
    horizontal[i] = Math.max(horizontal[i], horizontal[i - w] * decay)
    if (i % w) vertical[i] = Math.max(vertical[i], vertical[i - 1] * decay)
  }
  for (let i = w * h - w - 1; i >= 0; i--) {
    horizontal[i] = Math.max(horizontal[i], horizontal[i + w] * decay)
    if (i % w !== w - 1) vertical[i] = Math.max(vertical[i], vertical[i + 1] * decay)
  }
  return { lines, horizontal, vertical }
}
export function findBuildingViews({ mesh, eye, pixels, exif, picked, seed, survey }: BuildingSearch): BuildingView[] {
  const image = evidence(pixels)
  if (!image) return []
  const { lines, vertical, horizontal } = image
  const { width, height } = pixels
  // Without a start position a short or nearly featureless skyline fits
  // many unrelated façades. Never propose one on sparse evidence.
  if (
    survey &&
    !lines.some((line) => {
      const heights = line.flatMap((p) => (p ? [p.y] : []))
      return heights.length >= columns * 0.45 && Math.max(...heights) - Math.min(...heights) >= height * 0.06
    })
  )
    return []
  const { panorama, height: roof } = buildingProfile(mesh)
  const [x0, y0, z0] = eye
  const heading = seed?.bearing ?? exif.heading?.degrees
  const tilt = !seed && exif.tilt && Math.abs(exif.tilt.g - 1) < 0.05 ? exif.tilt.pitch : null
  const radius = picked ? 5 : clamp(exif.horizontalErrorMeters ?? 10, 5, 18)
  const fixed = seed?.hfov ?? exif.fov?.horizontal
  const lenses = fixed ? [fixed] : [44, 56, 68, 80]
  const tolerance = Math.max(3, height * 0.026)
  const counts = lines.map((l) => l.filter(Boolean).length)
  const scores = new Float64Array(lines.length)
  const observed = Array.from({ length: columns }, (_, i) => lines.map((l) => l[i]?.y ?? -1))
  const projected = new Float64Array(columns)
  function lens(hfov: number) {
    const focal = width / (2 * Math.tan((rad * hfov) / 2))
    const rays = lines[0].map((p, i) => {
      const x = Math.floor(p?.x ?? ((i + 0.5) * width) / columns)
      const angle = Math.atan((x - width / 2) / focal)
      return { x, theta: angle / rad, secant: 1 / Math.cos(angle) }
    })
    return { focal, rays, hfov }
  }
  function score(
    view: Profile,
    optics: ReturnType<typeof lens>,
    bearing: number,
    pitch: number,
    roll: number,
    stride: number,
  ) {
    const { focal, rays } = optics
    const tangent = Math.tan(pitch * rad)
    let value = 0,
      seen = 0,
      lastDepth = 0,
      lastRoof = 0,
      lastFoot = 0
    scores.fill(0)
    const error: number[] = []
    for (let c = 0; c < columns; c += stride) {
      const { x, theta, secant } = rays[c]
      const i = Math.round((bearing + theta + 720) / view.step) % view.rise.length
      const d = view.front[i]
      const cy = height / 2 + (x - width / 2) * roll * rad
      const project = (s: number) => cy - (focal * (s * secant - tangent)) / (1 + s * secant * tangent)
      const top = d ? project(view.rise[i]) : height
      projected[c] = top
      for (let j = 0; j < lines.length; j++) {
        const sky = observed[c][j]
        if (sky < 0) continue
        const offset = (sky - top) / tolerance
        scores[j] += 1 / (1 + offset * offset)
        if (offset > 2) scores[j] -= 0.3
      }
      const foot = d ? project(-1.6 / d) : height
      // When the tall wing ends, look along its wall, even if the next
      // column sees no building (or a much shorter one behind it).
      if (c && (Math.abs(d - lastDepth) > Math.max(3, d * 0.16) || Math.abs(top - lastRoof) > tolerance * 1.6)) {
        const start = Math.max(0, Math.min(top, lastRoof))
        const end = Math.min(height, top < lastRoof ? foot : lastFoot)
        if (end - start > height * 0.12) {
          let support = 0
          const ix = Math.max(0, Math.round(x - (width * stride) / columns / 2))
          for (let a = 1; a < 10; a++) {
            const y = Math.floor(start + ((end - start) * a) / 10)
            support += vertical[y * width + ix]
          }
          value += (support * (Math.abs(top - lastRoof) > tolerance * 4 ? 0.85 : 0.24)) / stride
        }
      }
      if (d) {
        const edge = (y: number) => (y >= 0 && y < height ? horizontal[Math.floor(y) * width + x] : 0)
        value += 0.08 * edge(top) + 0.34 * edge(foot)
        if (view.depth[i] > d + 2) value += 0.1 * edge(project(view.ledge[i]))
        seen++
      }
      lastDepth = d
      lastRoof = top
      lastFoot = foot
    }
    let best = 0
    for (let j = 1; j < scores.length; j++) if (scores[j] > scores[best]) best = j
    const count = counts[best]
    // Use the skyline to seed a view, with less weight than measured
    // facade breaks and the foot of the nearest wall.
    value = ((value + 0.4 * scores[best]) * stride) / columns
    if (heading !== undefined) value -= 0.12 * (angleDiff(heading, bearing) / 20) ** 2
    if (tilt !== null) value -= 0.2 * ((tilt - pitch) / 5) ** 2
    if (seen * stride < columns * 0.22) value -= 1
    let distance = 0,
      matched = 0
    if (stride === 1)
      for (let c = 0; c < columns; c++) {
        const sky = observed[c][best]
        if (sky < 0) continue
        const offset = Math.abs(sky - projected[c])
        distance += Math.min(offset, 4 * tolerance)
        error.push(offset)
        if (offset < tolerance) matched++
      }
    return { value, mean: distance / count, matched, error, count }
  }
  type Candidate = BuildingView & { value: number }
  const picks: Candidate[] = []
  function consider(pool: Candidate[], candidate: Candidate, limit: number) {
    if (pool.length === limit && pool[limit - 1].value >= candidate.value) return
    const index = pool.findIndex(
      (p) =>
        angleDiff(p.bearing, candidate.bearing) < 6 &&
        Math.abs(p.pitch - candidate.pitch) < 4 &&
        Math.hypot(p.eye[0] - candidate.eye[0], p.eye[2] - candidate.eye[2]) < 4,
    )
    if (index >= 0) {
      if (pool[index].value >= candidate.value) return
      pool.splice(index, 1)
    }
    pool.push(candidate)
    pool.sort((a, b) => b.value - a.value)
    pool.length = Math.min(pool.length, limit)
  }
  const optics = lenses.map(lens)
  const start = heading === undefined ? 0 : heading - 32,
    span = heading === undefined ? 360 : 64
  const coarse = heading === undefined ? 5 : 2
  const steps = heading === undefined ? 2 : 4
  const penalty = (x: number, z: number) => (survey ? 0 : (0.08 * ((x - x0) ** 2 + (z - z0) ** 2)) / radius ** 2)
  const eyes: Eye[] = survey ?? []
  if (!survey) {
    for (let a = -steps; a <= steps; a++)
      for (let b = -steps; b <= steps; b++) eyes.push([x0 + (a * radius) / steps, y0, z0 + (b * radius) / steps])
  }
  for (const [x, y, z] of eyes) {
    if (roof(x, z) > Math.max(0, y - mesh.base)) continue
    const view = panorama(x, y, z, survey ? 1 : 0.5)
    for (const l of optics)
      for (let bearing = start; bearing <= start + span; bearing += survey ? 10 : coarse) {
        for (let pitch = -24; pitch <= 36; pitch += survey ? 5 : 3) {
          const result = score(view, l, bearing, pitch, 0, survey ? 4 : 2)
          const value = result.value - penalty(x, z)
          if (picks.length === 8 && value <= picks[7].value) continue
          consider(
            picks,
            { eye: [x, y, z], value, bearing, pitch, hfov: l.hfov, roll: 0, matched: 0, columns: 0, error: 0 },
            8,
          )
        }
      }
  }
  const final: Candidate[] = []
  for (const p of picks) {
    const [x, y, z] = p.eye
    const profile = panorama(x, y, z, 0.125)
    let best: Candidate | undefined
    for (const fov of fixed ? [fixed] : [p.hfov - 4, p.hfov, p.hfov + 4]) {
      const l = lens(fov)
      for (const roll of [-2, 0, 2]) {
        const fine = refineAngles(
          (db, dp) => score(profile, l, p.bearing + db, p.pitch + dp, roll, 1),
          survey ? 5 : coarse / 2,
          survey ? 2.6 : 1.6,
        )
        const value = fine.value - penalty(x, z) - 0.005 * Math.abs(roll)
        if (!best || value > best.value)
          best = {
            ...p,
            value,
            bearing: (p.bearing + fine.bearing + 360) % 360,
            pitch: p.pitch + fine.pitch,
            hfov: fov,
            roll,
            matched: fine.matched,
            columns: fine.count,
            error: fine.error.sort((a, b) => a - b)[Math.floor(fine.count / 2)],
          }
      }
    }
    if (
      best &&
      (survey
        ? best.columns >= columns * 0.45 && best.matched >= best.columns * 0.66
        : best.matched >= Math.max(8, best.columns * 0.24))
    )
      consider(final, best, 3)
  }
  return final
}
