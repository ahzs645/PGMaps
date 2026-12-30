import * as T from 'three'
import { fieldOfView, type PhotoPose } from '@/lib/photoMatching/photoPose'
import type { Location } from '../core/route'
import { ground } from '../core/trail'

// Shots filmed from the red mower, with Ed's in the picture.
const during = (shots: number[][]) => (time: number) => shots.some(([from, to]) => time >= from && time < to)
export const onEd = during([[1253, 1264.5]])

// The big cow, on its own and with Michael looking up at it.
export const onCow = during([[1585.5, 1592.5]])

const highest = 40
const farthest = 150
// Where a skyline typically stands in the squeezed scene.
const skylineAt = 2000

/** The matched camera, with its height above the real ground in metres. */
export type FilmedFrom = PhotoPose & { eye: number }

/** Look at the simulator through a camera matched to the film. The drive
 * squeezes its distances, so the camera stands beside the vehicle rather than
 * at its own coordinates. Heading, tilt, roll and lens are the film's own, and
 * the ranges are drawn at their true angles. Lens distortion is left out. */
export function placeFilmCamera(
  camera: T.PerspectiveCamera,
  pose: FilmedFrom,
  stage: Location['stage'],
  subject: T.Vector3,
  camp: boolean,
) {
  const view = fieldOfView(pose.focalPx / Math.max(pose.width, pose.height), pose.width, pose.height)
  const across = view.horizontal
  const turn = T.MathUtils.degToRad(pose.bearing - stage.bearing)
  // A long lens was held farther back.
  const eye = T.MathUtils.clamp(pose.eye, 0.4, highest)
  const near = (camp ? 6 : 4.3) * Math.max(1, 65 / across)
  // From above, stand back until the subject comes into the foot of the picture.
  const down = T.MathUtils.degToRad(0.36 * view.vertical - pose.pitch)
  const back = eye > 4 && down > 0 ? Math.max(near, Math.min(farthest, eye / Math.tan(down))) : near
  const x = subject.x - Math.sin(turn) * back
  const z = subject.z + Math.cos(turn) * back
  camera.position.set(x, ground(stage.land, x, -z) + eye, z)
  // The ranges are drawn for an eye at the roadside. Seen from a drone, the
  // squeezed ones would sink by a degree, so tip the view to keep the ridge
  // where the film has it.
  const sink = Math.atan(Math.max(0, eye - 1.6) / skylineAt)
  camera.rotation.set(T.MathUtils.degToRad(pose.pitch) - sink, -turn, T.MathUtils.degToRad(pose.roll), 'YXZ')
  camera.fov = T.MathUtils.radToDeg(2 * Math.atan(Math.tan(T.MathUtils.degToRad(across) / 2) / camera.aspect))
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}
