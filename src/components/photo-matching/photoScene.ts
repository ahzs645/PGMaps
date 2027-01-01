/**
 * What a place gives the photo-matching parts, so one set of parts serves terrain, a building from outside and a room.
 *
 * A photo is matched the same way everywhere: hold it against the scene, choose or turn the camera, pair points, say
 * the camera is right. What differs is the scene. Each place fills this in and passes it to `PhotoStage`; nothing here
 * knows what is behind it.
 *
 * | Place | `view` | `guides` |
 * | --- | --- | --- |
 * | Terrain (visual quality) | a picture drawn by a worker, `live: false` | the terrain's skyline |
 * | Building from outside (campus) | a running 3D engine, `live: true` | walls, windows, rooflines, roads, curbs |
 * | Inside a building (campus) | a running 3D engine, turned once a drag ends | walls, doorways, steps |
 * | A panorama (campus) | a running 3D engine, `live: true`, with `PanoramaView` as the photo | as for the place it is in |
 *
 * What the parts do **not** assume, and must not start to:
 *
 * - **Outdoors.** No sky, sun, ground or compass is asked for. Lines over the photo are whatever `guides` draws.
 * - **A skyline.** `readOutlines` and `bestOutlineGaps` are called by a place that has an outline, never by a part.
 * - **GPS.** A camera is a place in the scene with an absolute height. It may come from a click, paired points or a
 *   room chosen from a list. A photo with no location is ordinary.
 * - **Metres of tolerance.** What counts as "the same camera" or "enough points" is the place's: five metres is GPS
 *   scatter on a hillside and the next room indoors.
 *
 * Points are `ControlPair`s: a photo pixel, `lng`, `lat` and `elevation`. A place with its own grid (a building model)
 * anchors it once and converts, as `photoFrame` does on campus.
 */
import type { ReactNode } from 'react'

import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import type { FramePoint } from './photoTurn'

export type CameraAngles = { bearing: number; pitch: number; roll: number }

export interface PhotoScene {
  /** The scene from the camera as it stands, filling its box; null until there is one. */
  view: ReactNode | null
  /**
   * Whether `view` follows the camera as it moves. A live view is turned during a drag. A picture is slid under the
   * pointer and the camera is changed once, on release.
   */
  live: boolean
  /** The camera, in the photo's own pixels. Without one the picture cannot be turned. */
  camera?: PhotoPose | null
  /** Takes the camera a drag asks for. Absent: dragging does not turn the camera. */
  turn?: (angles: CameraAngles) => void
  /**
   * A finger turns the camera only once **Turn** on the picture is pressed. For a place that keeps what a drag does: on
   * a phone a hand that scrolls or pinches would else change the photo's camera. A mouse is not asked.
   */
  askOnTouch?: boolean
  /**
   * Takes a click on either picture, as shares from its left and top, and which it was on. A drag still turns the
   * camera, and a swiped picture has its divider under the pointer instead.
   */
  pick?: (at: FramePoint, on: 'photo' | 'model') => void
  /** Lines over the photo and the scene, in a box the size of the photo. They take no clicks. */
  guides?: ReactNode
  /**
   * What is laid over each picture and takes presses itself, such as notes. It lies over all the rest, in a box the size
   * of the photo, and lets through what it does not want.
   */
  over?: (on: 'photo' | 'model') => ReactNode
  /** A CSS clip that leaves only part of the view: the building without its background. */
  clip?: string
}
