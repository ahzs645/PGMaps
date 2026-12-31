/**
 * What the model's lines are held against a photo with: the photo's edges, the points of the lines that a camera has in
 * sight, and the camera near it that lays them on the edges best (`lineFit.ts`).
 */
import {
  fitToLines,
  liesOf,
  movedBy,
  photoEdges,
  pointsOnLines,
  type Lies,
  type LinePoint,
  type PhotoEdges,
} from '@/lib/photoMatching/lineFit'
import type { SurfaceCamera } from '@/lib/photoMatching/surfaceProjection'
import type { Camera } from '../../campusPhoto'
import type { Indoors } from '../../walk/indoor.worker'
import type { CampusLines } from '../../walk/lines'
import { placeOf } from '../../walk/outdoors'
import { dropAt } from '../../walk/outdoorsDrop'
import type { WalkStage } from '../../walk/stage'
import { cameraOf, type PhotoCamera } from '../library'
import { campusPhotoPaths, everyLine, linePose } from '../photoLines'
import { eyeOf } from '../sightings'

export interface LineModel {
  stage: WalkStage
  indoors?: Indoors
  outdoors?: CampusLines
  inside?: CampusLines
}

/** How a camera from the lines is written down in the library. */
export const FROM_LINES = 'Laid on the lines of the model'

/** The photo's edges at the size that the lines are worked out at. */
export async function edgesOf(picture: string, pose: Camera): Promise<PhotoEdges> {
  const { width, height } = linePose(pose)
  const bitmap = await createImageBitmap(await (await fetch(picture)).blob())
  try {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw Error('This browser could not read the photo.')
    context.drawImage(bitmap, 0, 0, width, height)
    return photoEdges(context.getImageData(0, 0, width, height))
  } finally {
    bitmap.close()
  }
}

export const lineView = (pose: Camera): SurfaceCamera => ({ eye: eyeOf(pose), pose: linePose(pose) })

/** The points of every line that a camera has in sight. */
export function linesSeen({ stage, indoors, outdoors, inside }: LineModel, view: SurfaceCamera): LinePoint[] {
  const { eye, pose } = view
  stage.show(indoors)
  const fov = (Math.atan(pose.height / 2 / pose.focalPx) * 360) / Math.PI
  const distance = stage.sight({ eye, ...pose }, pose.width, pose.height, fov)
  const sources = [
    ...(outdoors ? [{ lines: outdoors, lift: indoors ? -dropAt(indoors.drop, eye[0], eye[2]) : 0 }] : []),
    ...(inside ? [{ lines: inside, lift: 0 }] : []),
  ]
  return pointsOnLines(campusPhotoPaths(sources, { eye, pose, distance }, everyLine), view, distance)
}

/** The lines of a camera by how they lie on the photo, as one path each, and the share that is on an edge. */
export interface Fitted {
  paths: Record<Lies, string>
  width: number
  height: number
  share: number
}
/** Pixels to each side of a point that are drawn for it: the whole way to the next, half of it, or a dot. */
const HALF: Record<Lies, number> = { on: 3.1, near: 1.5, off: 0.4 }

export function fittedLines(edges: PhotoEdges, points: readonly LinePoint[]): Fitted {
  const paths: Record<Lies, string[]> = { on: [], near: [], off: [] }
  for (const point of points) {
    const lies = liesOf(edges, point)
    const [dx, dy] = [point.ny * HALF[lies], -point.nx * HALF[lies]]
    const at = (sign: number) => `${(point.x + sign * dx).toFixed(1)} ${(point.y + sign * dy).toFixed(1)}`
    paths[lies].push(`M${at(-1)}L${at(1)}`)
  }
  return {
    paths: { on: paths.on.join(''), near: paths.near.join(''), off: paths.off.join('') },
    width: edges.width,
    height: edges.height,
    share: paths.on.length / Math.max(1, points.length),
  }
}

export interface Snapped {
  camera: PhotoCamera
  before: number
  after: number
  clear: boolean
}
/** Room for the page between two parts of the work. */
const breath = (signal: AbortSignal) => async () => {
  await new Promise((go) => setTimeout(go))
  signal.throwIfAborted()
}
/** The camera near this one whose lines lie best on the photo. None where too few are in sight. */
export async function snapToLines(
  edges: PhotoEdges,
  model: LineModel,
  pose: Camera,
  signal: AbortSignal,
): Promise<Snapped | undefined> {
  const start = lineView(pose)
  const fit = await fitToLines(edges, start, (view) => linesSeen(model, view), breath(signal))
  if (!fit) return
  const { move, before, after, clear } = fit
  const { eye, pose: turned } = movedBy(start, move)
  const [lng, lat] = placeOf(eye[0], eye[2])
  const camera = cameraOf({
    ...turned,
    ...{ lng, lat, altitudeMeters: eye[1], bearing: (turned.bearing + 360) % 360 },
    hfov: (Math.atan(turned.width / 2 / turned.focalPx) * 360) / Math.PI,
  })
  return { camera, before, after, clear }
}
