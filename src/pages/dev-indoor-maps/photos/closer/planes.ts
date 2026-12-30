/**
 * Photos as pictures that hang in the campus before the cameras that took them, and the view of someone who goes round
 * one of them. In the campus's own metres: x east, y up, z south. No DOM.
 */
import { cameraAxes, lensCentre } from '@/lib/photoMatching/photoPose'
import type { Vec3 } from '@/lib/photoMatching/surfaceProjection'
import type { LibraryPhoto } from '../library'

/** A picture in space: where it was taken from, and its corners from the top left, clockwise. */
export interface Hung {
  id: string
  url: string
  eye: Vec3
  corners: readonly [Vec3, Vec3, Vec3, Vec3]
  /** The one that is gone round. */
  open?: boolean
}

const RAD = Math.PI / 180
/** East, north and up to x, y and z. */
const local = ([east, north, up]: Vec3): Vec3 => [east, up, -north]
const along = (from: Vec3, ...steps: readonly (readonly [Vec3, number])[]): Vec3 =>
  steps.reduce<Vec3>(([x, y, z], [way, far]) => [x + way[0] * far, y + way[1] * far, z + way[2] * far], from)

/** A photo `far` metres before its camera, as large as it fills the camera's view there. */
export function hungAt(
  { camera, pano, width = 3, height = 4 }: LibraryPhoto,
  place: (at: readonly number[]) => readonly [number, number],
  far: number,
): Pick<Hung, 'eye' | 'corners'> | undefined {
  if (!camera || pano) return
  const [x, z] = place([camera.lng, camera.lat])
  const eye: Vec3 = [x, camera.altitudeMeters, z]
  const { right, down, forward } = cameraAxes(camera)
  const focal = width / 2 / Math.tan((camera.hfov * RAD) / 2)
  const [cx, cy] = lensCentre({ ...camera, width, height })
  const corner = (u: number, v: number) =>
    along(eye, [local(forward), far], [local(right), (far * (u - cx)) / focal], [local(down), (far * (v - cy)) / focal])
  return { eye, corners: [corner(0, 0), corner(width, 0), corner(width, height), corner(0, height)] }
}

/** Where someone stands who looks at a photo's camera from `far` metres off. */
export interface Round {
  bearing: number
  pitch: number
  far: number
}
export const PITCHES = [-85, 10] as const
export const FARS = [1, 60] as const
/** The start: over the shoulder of who took it. Indoors there is a ceiling and a wall behind. */
export const roundOf = (bearing: number, inside: boolean): Round => ({
  bearing: (bearing + 335) % 360,
  pitch: inside ? -8 : -24,
  far: inside ? 3 : 12,
})
export const turnedRound = (round: Round, right: number, up: number): Round => ({
  ...round,
  bearing: (((round.bearing + right) % 360) + 360) % 360,
  pitch: Math.max(PITCHES[0], Math.min(PITCHES[1], round.pitch + up)),
})
export const eyeRound = (middle: Vec3, { bearing, pitch, far }: Round): Vec3 =>
  along(middle, [local(cameraAxes({ bearing, pitch, roll: 0 }).forward), -far])
/** Whether an eye is so near a photo that it would hide the others: within half of its longer side. */
export function inTheWay({ corners }: Pick<Hung, 'corners'>, eye: Vec3): boolean {
  const [a, b, c, d] = corners
  const off = Math.hypot(...eye.map((v, i) => v - (a[i] + b[i] + c[i] + d[i]) / 4))
  return off < Math.max(Math.hypot(...a.map((v, i) => v - b[i])), Math.hypot(...a.map((v, i) => v - d[i]))) / 2
}
