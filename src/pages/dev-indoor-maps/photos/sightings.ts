/**
 * Asks the model of the first-person view what each photo's camera sees (`sight.ts` has the arithmetic). The stage has
 * one floor at a time, so whoever asks has shown the right one first. What was seen is kept for as long as the stage is.
 */
import { surfaceCamera, type Vec3 } from '@/lib/photoMatching/surfaceProjection'
import { lensCentre, type PhotoPose } from '@/lib/photoMatching/photoPose'
import type { Storey } from '../mapFloors'
import { metres } from '../walk/outdoors'
import type { WalkStage } from '../walk/stage'
import { bestShots, LOOK_SIDE, LOOK_WAYS, Patches, shownWell, wallArea, type Gaps, type Outlook } from './gaps'
import { floorOf, type PhotoCamera } from './library'
import {
  bestFirst,
  facingViews,
  inSight,
  kept,
  lensOf,
  sightingOf,
  slackFor,
  type ModelSpot,
  type PhotoView,
  type Sighting,
} from './sight'

/** Milliseconds at a time that the model is asked for, so the page goes on answering. */
const TURN = 14
export const nextTurn = () => new Promise((resolve) => setTimeout(resolve))

const known = new WeakMap<WalkStage, WeakMap<PhotoCamera, Map<string, Uint16Array>>>()
/** How far a view sees in the model, looked up once for each camera: one that is corrected is another camera. */
export function sightOfView(stage: WalkStage, view: PhotoView): Uint16Array {
  let cameras = known.get(stage)
  if (!cameras) known.set(stage, (cameras = new WeakMap()))
  const camera = view.photo.camera!
  let sides = cameras.get(camera)
  if (!sides) cameras.set(camera, (sides = new Map()))
  const key = `${view.photo.level} ${view.side}`
  let seen = sides.get(key)
  if (!seen) sides.set(key, (seen = kept(stage.sight(view, view.width, view.height, lensOf(view)))))
  return seen
}

/**
 * The photos that show any of some spots, the best first: one that was clicked, or a few up a thing whose height is not
 * known. `tell` has those found so far, for a list that fills.
 */
export async function findSightings(
  stage: WalkStage,
  views: readonly PhotoView[],
  spots: readonly ModelSpot[],
  { signal, tell }: { signal: AbortSignal; tell?: (found: Sighting[]) => void },
): Promise<Sighting[]> {
  const found = new Map<string, Sighting>()
  let since = performance.now()
  const looks = spots.flatMap((spot) => facingViews(views, spot).map((one) => ({ ...one, spot })))
  for (const { view, look, spot } of looks) {
    if (performance.now() - since > TURN) {
      tell?.(bestFirst([...found.values()]))
      await nextTurn()
      if (signal.aborted) break
      since = performance.now()
    }
    // Two sides of a panorama meet at a spot between them.
    if (!found.has(view.photo.id) && inSight(view, sightOfView(stage, view), look, slackFor(view, spot)))
      found.set(view.photo.id, sightingOf(view, look, spot))
  }
  return bestFirst([...found.values()])
}

/**
 * Where photos are missing on a floor, looked for from `places` along its halls: eyes in campus metres. The stage shows
 * that floor already.
 */
export async function findGaps(
  stage: WalkStage,
  allViews: readonly PhotoView[],
  floor: Storey,
  places: readonly Vec3[],
  { signal, tell }: { signal: AbortSignal; tell: (share: number) => void },
): Promise<Gaps | undefined> {
  let since = performance.now()
  const pause = async (share: number) => {
    if (performance.now() - since > TURN) {
      tell(share)
      await nextTurn()
      since = performance.now()
    }
    return !signal.aborted
  }
  const views = allViews.filter(({ photo }) => floorOf(photo.level) === floor)
  const patches = new Patches()
  const outlooks: Outlook[] = []
  for (const [i, eye] of places.entries()) {
    const outlook: Outlook = { stand: { eye }, sees: [] }
    for (const way of LOOK_WAYS)
      patches.look(outlook, way, stage.sight({ eye, bearing: way, pitch: 0, roll: 0 }, LOOK_SIDE, LOOK_SIDE, 90))
    outlooks.push(outlook)
    if (!(await pause((0.5 * i) / places.length))) return
  }
  const missing = new Set<number>()
  // Only what a photo from a hall could show counts, for the share as for the photos to take.
  const within = [...new Set(outlooks.flatMap(({ sees }) => sees.map(({ patch }) => patch)))]
  for (const [i, patch] of within.entries()) {
    if (!shownWell(patches.all[patch], views, (view) => sightOfView(stage, view))) missing.add(patch)
    if (!(await pause(0.5 + (0.5 * i) / within.length))) return
  }
  return {
    floor,
    shots: bestShots(outlooks, missing),
    wall: wallArea(within.length),
    shown: wallArea(within.length - missing.size),
  }
}

/** Pixels on the longer side of the picture that a click is looked up in. */
const PICK_SIDE = 720
/** Where a camera stands, in the campus's own metres. */
export const eyeOf = ({ lng, lat, altitudeMeters }: Pick<PhotoCamera, 'lng' | 'lat' | 'altitudeMeters'>): Vec3 => {
  const [x, z] = metres.at([lng, lat])
  return [x, altitudeMeters, z]
}

/**
 * The spots of the model that a camera has at places in its picture, shares from the left and top: one look for them
 * all. None in the sky.
 */
export function spotsAt(
  stage: WalkStage,
  { eye, pose }: { eye: Vec3; pose: PhotoPose },
  places: readonly { x: number; y: number }[],
  floor?: Storey,
): (ModelSpot | undefined)[] {
  const scale = PICK_SIDE / Math.max(pose.width, pose.height)
  const [width, height] = [pose.width, pose.height].map((side) => Math.max(1, Math.round(side * scale)))
  const small = { ...pose, width, height, focalPx: pose.focalPx * scale }
  const far = stage.sight({ eye, ...pose }, width, height, (Math.atan(height / 2 / small.focalPx) * 360) / Math.PI)
  const { point } = surfaceCamera({ eye, pose: small })
  const [cx, cy] = lensCentre(small)
  const hit = (i: number, j: number): Vec3 | undefined => {
    if (i < 0 || j < 0 || i >= width || j >= height) return
    const metres = far[j * width + i]
    if (!(metres > 0)) return
    const [u, v] = [(i + 0.5 - cx) / small.focalPx, (j + 0.5 - cy) / small.focalPx]
    return point(i + 0.5, j + 0.5, metres / Math.hypot(u, v, 1))
  }
  return places.map(({ x, y }) => {
    const [i, j] = [Math.floor(x * width), Math.floor(y * height)]
    const at = hit(i, j)
    if (!at) return
    // The surface's own way, from the spots a little to the side and below, where they are on it too.
    const step = (di: number, dj: number) => {
      const next = hit(i + di, j + dj)
      const away = next?.map((v, k) => v - at[k])
      return away && Math.hypot(...away) < 0.5 ? away : undefined
    }
    const across = step(3, 0) ?? step(-3, 0)
    const down = step(0, 3) ?? step(0, -3)
    let facing: Vec3 | undefined
    if (across && down) {
      const [a, b, c] = [
        across[1] * down[2] - across[2] * down[1],
        across[2] * down[0] - across[0] * down[2],
        across[0] * down[1] - across[1] * down[0],
      ]
      const size = Math.hypot(a, b, c)
      if (size > 0) facing = [a / size, b / size, c / size]
    }
    return { at, ...(floor && { floor }), ...(facing && { facing }) }
  })
}
/** The one spot at a place in its picture. */
export const spotAt = (
  stage: WalkStage,
  view: { eye: Vec3; pose: PhotoPose },
  place: { x: number; y: number },
  floor?: Storey,
) => spotsAt(stage, view, [place], floor)[0]
