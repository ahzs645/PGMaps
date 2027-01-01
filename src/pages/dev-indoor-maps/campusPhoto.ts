import { scenePerspective, type SceneCamera } from '@/lib/engines/sceneCamera'
import { solveFromControls, type ControlPair } from '@/lib/photoMatching/controlPose'
import {
  cameraAxes,
  lensCentre,
  localOffset,
  shiftOf,
  type LensShift,
  type PhotoPose,
} from '@/lib/photoMatching/photoPose'
import { metresBelowFloor } from '@/lib/photoMatching/groundCheck'
import { ownPhotoPose, DEFAULT_HORIZONTAL_FOV, type ExifReading } from '@/lib/photoMatching/exifPose'
import type { SurfaceMesh } from '@/lib/photoMatching/surfaceProjection'
import type { GroundHeight } from './campusGround'

export type Spot = Pick<ControlPair, 'lng' | 'lat' | 'elevation'>
export type Picture = { width: number; height: number; exif: ExifReading }
export type Origin = { lng: number; lat: number }
export const MIN_PAIRS = 6
/** Metres from the ground to a standing person's eye. */
export const EYE_HEIGHT = 1.6

// The survey has no height under a roof. There, take the lowest ground
// close by, so that a camera is only called too low when it is.
export function groundNear(ground: GroundHeight, [lng, lat]: readonly [number, number]) {
  const here = ground([lng, lat])
  if (here != null) return here
  const { at } = photoFrame({ lng, lat })
  for (const radius of [4, 8, 16, 32]) {
    const heights = Array.from({ length: 12 }, (_, i) => {
      const spot = at(radius * Math.cos((i * Math.PI) / 6), 0, radius * Math.sin((i * Math.PI) / 6))
      return ground([spot.lng, spot.lat])
    }).filter((h) => h != null)
    if (heights.length) return Math.min(...heights)
  }
  return null
}

/** Metres a camera is under the ground, past the survey's own error. Null when it is not. */
export const metresUnderground = (pose: Pick<PhotoPose, 'lng' | 'lat' | 'altitudeMeters'>, ground?: GroundHeight) =>
  ground ? metresBelowFloor(pose, (at) => groundNear(ground, at), 0.5) : null

/** What the person keeps as it is while the points move the rest. */
export type Holds = {
  /** The eye's height, as it starts. */
  height: boolean
  /** Its place on the map. */
  place: boolean
  /** The lens: the recorded one, or the one the camera has now. */
  lens: boolean
  /** That the lens looks at the picture's middle. Let go of it for one that was cropped or straightened. */
  middle: boolean
}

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

export function matchPhoto(
  photo: Picture,
  eye: Spot,
  pairs: ControlPair[],
  holds: Holds = { height: false, place: false, lens: !!photo.exif.fov, middle: true },
  /** Degrees across, and how far off the middle, where the camera already has a lens of its own. */
  lens?: Pick<Camera, 'hfov' | keyof LensShift>,
) {
  if (pairs.length < MIN_PAIRS) return null
  const { width, height } = photo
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
  const start = { ...cameraFromEye(photo, eye, undefined, lens?.hfov), ...(lens && shiftOf(lens)) }
  const fit = solveFromControls({
    pairs,
    start,
    pixelSigma: Math.max(1, width / 500),
    unknowns: {
      hfov: holds.lens ? { mode: 'fixed' } : { mode: 'free' },
      up: holds.height ? { mode: 'fixed' } : { mode: 'prior', value: 0, tolerance: 5 },
      // A tilt and a shift look much alike, so the points have to ask for a shift.
      ...(!holds.middle && {
        shiftX: { mode: 'prior', value: 0, tolerance: 0.2 },
        shiftY: { mode: 'prior', value: 0, tolerance: 0.2 },
      }),
      ...(holds.place && { east: { mode: 'fixed' }, north: { mode: 'fixed' } }),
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

// Live engines have an upright camera that looks at the middle of its frame.
// Enlarge the frame while keeping the focal length in pixels, put its middle
// where the photo's lens looks, then rotate it there and crop to the photo.
export function photoCamera(frame: PhotoFrame, pose: PhotoPose) {
  const { width, height, roll, focalPx } = pose
  const angle = (roll * Math.PI) / 180
  const [cos, sin] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))]
  const [cx, cy] = lensCentre(pose)
  // From where the lens looks to the photo's farther sides.
  const [far, high] = [Math.max(cx, width - cx), Math.max(cy, height - cy)]
  const scale = 2 * Math.max((cos * far + sin * high) / width, (sin * far + cos * high) / height)
  const [x, y, z] = frame.point({ ...pose, elevation: pose.altitudeMeters })
  const vfov = (Math.atan((height * scale) / (2 * focalPx)) * 360) / Math.PI
  const camera: SceneCamera = {
    position: [x, -z, y],
    bearingDegrees: pose.bearing,
    pitchDegrees: pose.pitch,
    verticalFovDegrees: vfov,
    projection: scenePerspective(vfov, { width: width * scale, height: height * scale, pixelRatio: 1 }),
  }
  return { camera, scale, middle: [cx / width, cy / height] as const }
}

/** Where the frame of `photoCamera` goes over the photo. */
export const frameOver = ({ scale, middle }: Omit<ReturnType<typeof photoCamera>, 'camera'>, roll: number) => ({
  left: middle[0] * 100 + '%',
  top: middle[1] * 100 + '%',
  width: scale * 100 + '%',
  height: scale * 100 + '%',
  transform: `translate(-50%, -50%) rotate(${roll}deg)`,
})

export type Camera = PhotoPose & { hfov: number }
export function cameraFromEye(
  { width, height, exif }: Picture,
  eye: Spot,
  angles?: Pick<Camera, 'bearing' | 'pitch' | 'roll' | 'hfov' | keyof LensShift>,
  lens?: number,
): Camera {
  const hfov = angles?.hfov ?? lens ?? exif.fov?.horizontal ?? DEFAULT_HORIZONTAL_FOV
  const pose = ownPhotoPose(
    {
      lng: eye.lng,
      lat: eye.lat,
      altitudeMeters: eye.elevation,
      eyeHeightMeters: EYE_HEIGHT,
      hfov,
      bearing: angles?.bearing ?? exif.heading?.degrees ?? 0,
      pitch: angles?.pitch ?? exif.tilt?.pitch ?? 0,
      // Not the phone's roll: a walking phone feels its own steps. Beside upright lines in 50 photos of one walk it was
      // out by 3.9 degrees on average, and a level camera by 3.2.
      roll: angles?.roll ?? 0,
    },
    eye.elevation,
    width,
    height,
  )
  return { ...pose, hfov, ...(angles && shiftOf(angles)) }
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
