/**
 * One campus photo as it is worked on, and what can be asked of the model for it. Free of DOM access.
 */
import type { BuildingSearch, BuildingView } from '@/lib/photoMatching/buildingFit'
import type { EdgeReview } from '@/lib/photoMatching/edgeReview'
import type { MatchedCamera } from '@/lib/photoMatching/matchedCamera'
import type { PointPairs } from '@/lib/photoMatching/pointPairs'
import { tiedWith } from '@/lib/photoMatching/settled'
import { cameraFromEye, type Camera as Pose, type matchPhoto, type Picture, type Spot } from './campusPhoto'
import type { GroundHeight } from './campusGround'
import type { Model } from './campusPhotoScene'
import type { Storey } from './mapFloors'

export type Photo = Picture & { blob: Blob; pixels: ImageData }
export type ShotSource = 'overlap' | 'edges' | 'saved' | 'GPS' | 'adjusted' | 'points' | 'outline'
export type AcceptedShot = { pose: Pose; source?: ShotSource; at: string; review?: EdgeReview }
export type Shot = {
  file: File
  /** The floor it was taken on, for the model's rooms. Outdoors has none. */
  floor?: Storey
  /** A camera waiting for the photo to be read: from a file, or kept from last time. */
  saved?: MatchedCamera
  /** `saved` is only what the phone recorded, this many metres out if it said: where the search starts. */
  byPhone?: { error?: number }
  kept?: Pose
  photo?: Photo
  error?: string
  request?: BuildingSearch
  candidates?: BuildingView[]
  /** Other views fit about as well as the first, so none was chosen. */
  unsettled?: boolean
  selection?: number
  pose?: Pose
  /** The camera the person said is right. It is accepted while `pose` is still that camera. */
  accepted?: AcceptedShot
  source?: ShotSource
  /** Points paired with the model, and the camera's place they start from. */
  points?: PointPairs
  eye?: Spot
  /** The landmark fit `pose` came from. */
  fit?: NonNullable<ReturnType<typeof matchPhoto>>
}
export type Change = (patch: Partial<Shot>) => void

export const isAccepted = (shot: Pick<Shot, 'accepted' | 'pose'>) => !!shot.accepted && shot.accepted.pose === shot.pose

export const spot = (pose: Pick<Pose, 'lng' | 'lat' | 'altitudeMeters'>): Spot => ({
  lng: pose.lng,
  lat: pose.lat,
  elevation: pose.altitudeMeters,
})
export const viewPose = (model: Model, photo: Photo, v: BuildingView) => cameraFromEye(photo, model.at(...v.eye), v)

/**
 * Two views within this share of the best score tie. Measured on 46 photos of the courtyard with cameras known from
 * structure from motion, each searched from about 3 m off its place. With no compass the best view faced the wrong way
 * in 14 of the 43 that gave any view; at this share 2 of those still settle, and 5 right ones wait for a person. With a
 * compass up to 15° out, 4 of 39 were wrong, 3 still settle, and 4 right ones wait. The score is the roofline search's
 * own: visual quality's skyline search has another scale and its own margin.
 */
export const VIEW_TIE_SHARE = 0.12
export const unsettled = (views: readonly BuildingView[]) =>
  tiedWith(
    views.map(({ value = 0, bearing, eye: [x, , z] }) => ({ value, bearing, place: [x, z] as const })),
    VIEW_TIE_SHARE,
  ).length > 0

export function search(model: Model, photo: Photo, eye: Spot, picked: boolean, pose?: Pose): BuildingSearch {
  const { positions, indices } = model.drawing
  return {
    mesh: { positions, indices, base: model.base },
    eye: model.point(eye),
    pixels: photo.pixels,
    picked,
    exif: photo.exif,
    seed: pose && { bearing: pose.bearing, hfov: pose.hfov },
  }
}

// Sample a bounded grid around the selected exterior. These are search
// origins only. The user must explicitly choose a view before it gets a pin.
export function surveyEyes(model: Model, ground?: GroundHeight) {
  const { positions } = model.drawing
  let west = Infinity,
    north = Infinity,
    east = -Infinity,
    south = -Infinity
  for (let i = 0; i < positions.length; i += 3) {
    west = Math.min(west, positions[i])
    east = Math.max(east, positions[i])
    north = Math.min(north, positions[i + 2])
    south = Math.max(south, positions[i + 2])
  }
  const cell = Math.max(12, (east - west + 80) / 21, (south - north + 80) / 21)
  const eyes: BuildingSearch['eye'][] = []
  for (let x = west - 40; x < east + 40; x += cell)
    for (let z = north - 40; z < south + 40; z += cell) {
      const { lng, lat } = model.at(x, model.base, z)
      const elevation = ground?.([lng, lat])
      if (elevation === null) continue
      eyes.push([x, (elevation ?? model.base) + 1.6, z])
    }
  return eyes
}
