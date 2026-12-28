/**
 * The road view's camera: the toolkit's eye-level controller (`@pgmaps/geo-toolkit/eye-level`) with the page's
 * names and its surveyed eye. The lifecycle, its geometry and its silent-failure rules live in the toolkit.
 */
import {
  EyeLevelController,
  type EyeLevelCameraOptions,
  type EyeLevelMap,
  type EyeLevelOptions,
  type EyeLevelPose,
  type EyeLevelStatus,
} from '@pgmaps/geo-toolkit/eye-level'
import { surveyedEyeAt } from './viewpointStand'
import type { SurveyedEye } from './types'

export { finiteCamera } from '@pgmaps/geo-toolkit/eye-level'
export type DrivePose = Omit<EyeLevelPose, 'eyeElevationGiven'> & {
  /** The eye stands at the reviewer's surveyed elevation, not the terrain model's ground + eye height. */
  eyeSurveyed?: boolean
}
export type DriveStatus = EyeLevelStatus
export type CameraOptions = EyeLevelCameraOptions
export type DriveMap = EyeLevelMap
export type DriveOptions = Omit<EyeLevelOptions, 'eyeElevationAt' | 'onPosition'> & {
  /**
   * A stood-at viewpoint's surveyed eye elevation: within `SURVEYED_EYE_REACH_METERS` of its point
   * the eye stands there instead of on the terrain model's ground + `eyeHeightMeters`.
   */
  surveyedEye?: SurveyedEye | null
  onPosition: (pose: DrivePose) => void
}

function drivePose({ eyeElevationGiven, ...pose }: EyeLevelPose): DrivePose {
  return eyeElevationGiven ? { ...pose, eyeSurveyed: true } : pose
}

export class DriveController extends EyeLevelController {
  tick(now: number, options: DriveOptions): void {
    const { surveyedEye, onPosition, ...rest } = options
    super.tick(now, {
      ...rest,
      eyeElevationAt: surveyedEye ? (point) => surveyedEyeAt(surveyedEye, point) : null,
      onPosition: (pose) => onPosition(drivePose(pose)),
    })
  }
}
