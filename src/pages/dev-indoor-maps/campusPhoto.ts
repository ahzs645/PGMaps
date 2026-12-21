import { scenePerspective, type SceneCamera } from '@/lib/engines/sceneCamera'
import { solveFromControls, type ControlPair } from '@/lib/photoMatching/controlPose'
import { cameraAxes, localOffset, type PhotoPose } from '@/lib/photoMatching/photoPose'
import { ownPhotoPose, DEFAULT_HORIZONTAL_FOV, type ExifReading } from '@/lib/photoMatching/exifPose'
import type { SurfaceMesh } from '@/lib/photoMatching/surfaceProjection'
import type { GroundHeight } from './campusGround'

export type Spot = Pick<ControlPair, 'lng' | 'lat' | 'elevation'>
export type Picture = { width: number; height: number; exif: ExifReading }
export type Origin = { lng: number; lat: number }
export const MIN_PAIRS = 6

// Keep the walk-up capture area. A saved long shot can also stand
// outside it if it points towards the campus centre. Keep the whole
// campus inside the local perspective renderer's 2 km depth range.
export function campusViewInRange(
  [x, h, z]: [number, number, number],
  base: number,
  camera: Pick<Camera, 'bearing' | 'pitch' | 'roll' | 'hfov'>,
) {
  if (Math.hypot(x, z) <= 400 && Math.abs(h - base) <= 200) return true
  const dh = base - h
  if (h < base || Math.hypot(x, dh, z) > 1600) return false
  const { forward, right, down } = cameraAxes(camera)
  const depth = -x * forward[0] + z * forward[1] + dh * forward[2]
  const across = -x * right[0] + z * right[1] + dh * right[2]
  // A saved camera can load before the photo dimensions are known.
  // Allow the same angular margin about each axis for this coarse check.
  const vertical = -x * down[0] + z * down[1] + dh * down[2]
  return depth > 0 && Math.max(Math.abs(across), Math.abs(vertical)) < depth * Math.tan((camera.hfov * Math.PI) / 360)
}

// Use the same local axes and scale as the visual-quality solver for mesh hits
// and for projecting the solved eye back into the view. Heights are absolute.
export function photoFrame(origin: Origin) {
  const east = 111320 * Math.cos((origin.lat * Math.PI) / 180)
  return {
    origin,
    at(x: number, y: number, z: number): Spot {
      return { lng: origin.lng + x / east, lat: origin.lat - z / 110574, elevation: y }
    },
    point({ lng, lat, elevation }: Spot): [number, number, number] {
      return [(lng - origin.lng) * east, elevation, (origin.lat - lat) * 110574]
    },
  }
}
export type PhotoFrame = ReturnType<typeof photoFrame>

export function matchPhoto(photo: Picture, eye: Spot, pairs: ControlPair[]) {
  if (pairs.length < MIN_PAIRS) return null
  const { width, height, exif } = photo
  // A line of posts alone cannot constrain the camera. Require points
  // spread in two dimensions on the picture, and distinct 3D landmarks.
  if (
    new Set(pairs.map((p) => p.pixel.join(','))).size < MIN_PAIRS ||
    new Set(pairs.map((p) => [p.lng, p.lat, p.elevation].join(','))).size < MIN_PAIRS
  )
    return null
  const [x0, y0] = pairs[0].pixel
  const spread = pairs.some(({ pixel: [x, y] }) =>
    pairs.some(({ pixel: [u, v] }) => Math.abs((x - x0) * (v - y0) - (y - y0) * (u - x0)) >= 0.01 * width * height),
  )
  if (!spread) return null
  const frame = photoFrame(pairs[0])
  const offsets = pairs.map((p) => frame.point({ ...p, elevation: p.elevation - pairs[0].elevation }))
  const distinct = offsets.some(([x, y, z]) =>
    offsets.some(([a, b, c]) => Math.hypot(y * c - z * b, z * a - x * c, x * b - y * a) > 0.1),
  )
  if (!distinct) return null
  const start = cameraFromEye(photo, eye)
  const fit = solveFromControls({
    pairs,
    start,
    pixelSigma: Math.max(1, width / 500),
    unknowns: {
      hfov: exif.fov ? { mode: 'fixed' } : { mode: 'free' },
      up: { mode: 'prior', value: 0, tolerance: 5 },
    },
  })
  if (
    !fit ||
    !Number.isFinite(fit.rmsPx) ||
    Math.abs(fit.pose.pitch) >= 90 ||
    fit.pose.hfov <= 2 ||
    fit.pose.hfov >= 150 ||
    Math.hypot(...localOffset(start, fit.pose.lng, fit.pose.lat, fit.pose.altitudeMeters)) > 100
  )
    return null
  // The generic solver reports a maximum over finite projections. If a
  // withheld point goes behind the camera the check as a whole has failed.
  const miss = (p: (typeof fit.pairs)[number]) => (p.heldOutPx === null ? Infinity : p.heldOutPx * p.metresPerPx)
  const worst = fit.pairs.reduce((a, b) => (miss(a) >= miss(b) ? a : b))
  return { ...fit, worstId: worst.id, heldOutMetresMax: Number.isFinite(miss(worst)) ? fit.heldOutMetresMax : null }
}

// Live engines have an upright camera. Enlarge the frame while keeping the
// focal length in pixels, then rotate the rendered view and crop to the photo.
export function photoCamera(frame: PhotoFrame, pose: PhotoPose) {
  const { width, height, roll, focalPx } = pose
  const angle = (roll * Math.PI) / 180
  const scale = Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)) * Math.max(width / height, height / width)
  const [x, y, z] = frame.point({ ...pose, elevation: pose.altitudeMeters })
  const vfov = (Math.atan((height * scale) / (2 * focalPx)) * 360) / Math.PI
  const camera: SceneCamera = {
    position: [x, -z, y],
    bearingDegrees: pose.bearing,
    pitchDegrees: pose.pitch,
    verticalFovDegrees: vfov,
    projection: scenePerspective(vfov, { width: width * scale, height: height * scale, pixelRatio: 1 }),
  }
  return { camera, scale }
}

export type Camera = PhotoPose & { hfov: number }
export function cameraFromEye(
  { width, height, exif }: Picture,
  eye: Spot,
  angles?: Pick<Camera, 'bearing' | 'pitch' | 'roll' | 'hfov'>,
): Camera {
  const hfov = angles?.hfov ?? exif.fov?.horizontal ?? DEFAULT_HORIZONTAL_FOV
  const pose = ownPhotoPose(
    {
      lng: eye.lng,
      lat: eye.lat,
      altitudeMeters: eye.elevation,
      eyeHeightMeters: 1.6,
      hfov,
      bearing: angles?.bearing ?? exif.heading?.degrees ?? 0,
      pitch: angles?.pitch ?? exif.tilt?.pitch ?? 0,
      roll: angles?.roll ?? 0,
    },
    eye.elevation,
    width,
    height,
  )
  return { ...pose, hfov }
}

// The map continues exterior walls into its terrain depth buffer. The photo
// camera has no terrain mesh. End those walls at nearby measured grade on
// the downhill side. Never lift a wall through a door or move a tread.
export function photoWallBases(
  { positions, indices, common }: SurfaceMesh & { common: number },
  at: (x: number, z: number) => [number, number],
  ground: GroundHeight,
  base: number,
  deck: number,
) {
  const candidates = new Set<number>()
  const fixed = new Set<number>()
  for (let i = 0; i < common; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2]
    // Only full-height wall faces in the ground band. Short faces
    // include the bottom risers and the return under the parking side.
    const top = base + Math.max(positions[a * 3 + 1], positions[b * 3 + 1], positions[c * 3 + 1])
    const vertices = top < deck - 0.01 ? fixed : candidates
    for (const j of [a, b, c]) if (positions[j * 3 + 1] === 0) vertices.add(j)
  }
  const heights = new Map<number, number>()
  for (const j of candidates) {
    if (fixed.has(j)) continue // A short return can share a corner with a full wall.
    const x = positions[j * 3],
      z = positions[j * 3 + 2]
    const samples: number[] = []
    // The two-metre grid intentionally has holes underneath buildings.
    // Prefer the closest ring with coverage on the outside of the wall.
    for (const radius of [2, 4]) {
      for (let k = 0; k < 8; k++) {
        const angle = (k * Math.PI) / 4
        const h = ground(at(x + radius * Math.cos(angle), z + radius * Math.sin(angle)))
        if (h != null && Number.isFinite(h)) samples.push(h)
      }
      if (samples.length >= 3) break
    }
    if (samples.length < 3) continue
    samples.sort((a, b) => a - b)
    const grade = samples[Math.floor(samples.length / 2)]
    if (grade < base - 0.5) heights.set(j, grade)
  }
  return heights
}
