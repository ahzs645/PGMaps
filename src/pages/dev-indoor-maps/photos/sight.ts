/**
 * Which photos show a spot of the model, and how well. Each photo's camera has a small picture of how far it sees in
 * the model (`sight` in `walk/stage.ts`), so a wall between them hides the spot however near the camera stands. All in
 * the campus's own metres: x east, y up, z south. No DOM and no map.
 */
import { cameraAxes, lensCentre, shiftOf, type LensShift } from '@/lib/photoMatching/photoPose'
import type { Vec3 } from '@/lib/photoMatching/surfaceProjection'
import { floorOf, isMatched, isTrusted, onCampus, readLevel, type LibraryPhoto, type PhotoCamera } from './library'
import type { Storey } from '../mapFloors'

/** A spot on the model. Each floor of the model has its own heights, so a spot is on one floor or outdoors. */
export interface ModelSpot {
  at: Vec3
  floor?: Storey
  /** Straight into the surface there, away from who looked at it, where it is known. */
  facing?: Vec3
}

/** The same as the page and an address have it. Without a height it is a thing on a floor or the ground, of some size. */
export interface AskedSpot {
  lng: number
  lat: number
  /** Metres above the sea, in the model of its floor. */
  height?: number
  floor?: Storey
  facing?: Vec3
}

/** Pixels on the longer side of the small picture of distances. */
const SIDE = 128
/** The sides that a panorama is looked at in: enough of up and down for what stands on the ground. */
const SIDES = [0, 90, 180, 270]

/** A photo's camera, or one side of a panorama. */
export interface PhotoView extends LensShift {
  photo: LibraryPhoto
  /** Which side of a panorama, degrees from the middle of its picture. */
  side: number
  eye: Vec3
  bearing: number
  pitch: number
  roll: number
  /** The small picture's size, and its focal length in its own pixels. */
  width: number
  height: number
  focal: number
  /** Pixels of the kept picture that a radian takes up in its middle. */
  sharp: number
  /** Metres that the camera may be out: a rough one is not held to the wall's own line. */
  slack: number
  right: Vec3
  down: Vec3
  ahead: Vec3
}

/** The longer side of the kept picture: a smaller copy is what can be opened, wherever there is one. */
const KEPT = 1800
const KEPT_PANO = 4096
const RAD = Math.PI / 180
/** East, north and up to the campus's x, y and z. */
const local = ([east, north, up]: Vec3): Vec3 => [east, up, -north]

/** What a photo looks at. None where only the phone says where it stood, metres out, or its floor is not known. */
export function viewsOf(photo: LibraryPhoto, place: (at: readonly number[]) => readonly [number, number]): PhotoView[] {
  const { camera, pano, width = 3, height = 4, copy, level } = photo
  if (!camera || !isMatched(photo) || !level || level === 'indoors') return []
  const [x, z] = place([camera.lng, camera.lat])
  const eye: Vec3 = [x, camera.altitudeMeters, z]
  const slack = isTrusted(photo) ? 0.35 : 0.8
  const view = (side: number, angles: Omit<PhotoCamera, 'lng' | 'lat' | 'altitudeMeters'>, w: number, h: number) => {
    const focal = w / 2 / Math.tan((angles.hfov * RAD) / 2)
    const axes = cameraAxes(angles)
    return {
      side,
      focal,
      width: w,
      height: h,
      right: local(axes.right),
      down: local(axes.down),
      ahead: local(axes.forward),
    }
  }
  if (pano) {
    const across = copy ? Math.min(width, KEPT_PANO) : Math.max(width, 4 * 90)
    return SIDES.map((side) => {
      const angles = { bearing: (camera.bearing + side) % 360, pitch: 0, roll: 0, hfov: 90 }
      return { photo, eye, slack, sharp: across / (2 * Math.PI), ...angles, ...view(side, angles, SIDE, SIDE) }
    })
  }
  const scale = SIDE / Math.max(width, height)
  const small = view(0, camera, Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)))
  const long = copy ? Math.min(KEPT, Math.max(width, height)) : Math.max(width, height)
  const { bearing, pitch, roll } = camera
  const sharp = (small.focal * long) / SIDE
  return [{ photo, eye, slack, sharp, bearing, pitch, roll, ...small, ...shiftOf(camera) }]
}

/** The lens of a view from top to bottom, degrees, as the model's camera takes it. */
export const lensOf = ({ height, focal }: Pick<PhotoView, 'height' | 'focal'>) =>
  (2 * Math.atan(height / 2 / focal)) / RAD

/** Where a view has a spot: shares of its width and height, and metres straight from the eye. */
export interface Look {
  x: number
  y: number
  far: number
}
export function lookAt(view: PhotoView, [px, py, pz]: Vec3): Look | undefined {
  const { eye, right, down, ahead, focal, width, height } = view
  const [dx, dy, dz] = [px - eye[0], py - eye[1], pz - eye[2]]
  const depth = dx * ahead[0] + dy * ahead[1] + dz * ahead[2]
  if (depth < 0.1) return
  const [cx, cy] = lensCentre(view)
  const x = (cx + ((dx * right[0] + dy * right[1] + dz * right[2]) * focal) / depth) / width
  const y = (cy + ((dx * down[0] + dy * down[1] + dz * down[2]) * focal) / depth) / height
  return x > 0 && x < 1 && y > 0 && y < 1 ? { x, y, far: Math.hypot(dx, dy, dz) } : undefined
}

/** Metres in a small picture of distances: whole centimetres, and 0 where a view sees nothing or past 650 m. */
export const FAR_OFF = 0
export function kept(distance: Float32Array): Uint16Array {
  const small = new Uint16Array(distance.length)
  for (let i = 0; i < distance.length; i++) small[i] = distance[i] < 655 ? Math.round(distance[i] * 100) : FAR_OFF
  return small
}

/**
 * Whether nothing stands before a spot that a view has at `look`. The pixels round it count too: a railing or the edge
 * of a door is thinner than one.
 */
export function inSight(
  { width, height, slack }: PhotoView,
  distance: Uint16Array,
  { x, y, far }: Look,
  out = slack,
): boolean {
  const [i, j] = [Math.floor(x * width), Math.floor(y * height)]
  const least = (far * 0.985 - out) * 100
  for (let v = Math.max(0, j - 1); v <= Math.min(height - 1, j + 1); v++)
    for (let u = Math.max(0, i - 1); u <= Math.min(width - 1, i + 1); u++) {
      const sees = distance[v * width + u]
      if (sees === FAR_OFF || sees >= least) return true
    }
  return false
}

/** Pixels of the kept picture that a metre takes up on a surface, seen as slanted as it is. */
export function sharpness(
  { eye, sharp }: Pick<PhotoView, 'eye' | 'sharp'>,
  { at, facing }: Pick<ModelSpot, 'at' | 'facing'>,
  far: number,
) {
  if (!facing) return sharp / far
  const [dx, dy, dz] = [eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]
  return (sharp / far) * Math.abs((dx * facing[0] + dy * facing[1] + dz * facing[2]) / far)
}

/** Metres that a wall hides what is on its other side from: less than the thinnest is thick. */
const THIN = 0.08
/** Whether a view looks at a surface from behind. A railing can be seen so, and a poster on a wall cannot. */
export const slackFor = ({ eye, slack }: PhotoView, { at, facing }: ModelSpot) =>
  facing && (eye[0] - at[0]) * facing[0] + (eye[1] - at[1]) * facing[1] + (eye[2] - at[2]) * facing[2] > 0.02
    ? THIN
    : slack

/** Fewer pixels a metre than this tell nothing of a door or a railing. */
export const LEAST = 12
/** From these on, pixels a metre, a photo shows the shape of a thing, and its small parts and lettering. */
export const SHAPE = 60
export const DETAIL = 200

/** A photo that shows a spot. */
export interface Sighting {
  photo: LibraryPhoto
  /** Where in the whole photo, shares from its left and top. */
  x: number
  y: number
  /** Metres from the camera. */
  far: number
  /** Pixels a metre there. */
  sharp: number
  /** The share of the picture's width that a metre takes up there. */
  metre: number
}

/** The views that have a spot before them near enough, the nearest first. What hides it is not looked at yet. */
export function facingViews(views: readonly PhotoView[], spot: ModelSpot): { view: PhotoView; look: Look }[] {
  return views
    .flatMap((view) => {
      if (floorOf(view.photo.level) !== spot.floor) return []
      const look = lookAt(view, spot.at)
      return look && view.sharp / look.far >= LEAST ? [{ view, look }] : []
    })
    .sort((a, b) => a.look.far - b.look.far)
}

/** Where a side of a panorama has something, in the whole picture. */
function inPicture({ photo, side, focal, width, height }: PhotoView, { x, y }: Look): [number, number] {
  if (!photo.pano) return [x, y]
  const [u, v] = [((x - 0.5) * width) / focal, ((y - 0.5) * height) / focal]
  const across = Math.atan(u) / RAD + side
  return [(((0.5 + across / 360) % 1) + 1) % 1, 0.5 + Math.atan2(v, Math.hypot(u, 1)) / Math.PI]
}

export function sightingOf(view: PhotoView, look: Look, spot: ModelSpot): Sighting {
  const [x, y] = inPicture(view, look)
  const across = view.photo.pano ? 2 * Math.PI : view.width / view.focal
  return {
    photo: view.photo,
    x,
    y,
    far: look.far,
    sharp: sharpness(view, spot, look.far),
    metre: 1 / look.far / across,
  }
}

/** Near the edge of a picture little is seen round the spot, and a rough camera may have it beside the spot. */
const worth = ({ photo, x, y, sharp }: Sighting) => {
  const edge = photo.pano ? 1 : Math.min(1, 0.4 + 3 * Math.min(x, 1 - x, y, 1 - y))
  return Math.min(sharp, 3 * DETAIL) * edge * (isTrusted(photo) ? 1 : 0.6)
}
/** The best first: large, straight on, away from the edge and from a camera that is known well. */
export const bestFirst = (sightings: readonly Sighting[]) => [...sightings].sort((a, b) => worth(b) - worth(a))

/** The spot in an address, `spot=lng,lat,height,floor` and the way its surface faces, and back. No floor is outdoors. */
export const spotText = ({ lng, lat, height = 0, floor, facing }: AskedSpot) =>
  [lng.toFixed(7), lat.toFixed(7), height.toFixed(2), floor ?? '', ...(facing?.map((one) => one.toFixed(2)) ?? [])]
    .join()
    .replace(/,+$/, '')
export function readSpot(text: string | null): AskedSpot | undefined {
  const [lng, lat, height, level, ...way] = (text ?? '').split(',')
  const at = { lng: Number(lng), lat: Number(lat), height: Number(height) }
  if (!text || !height || !Number.isFinite(at.lng + at.lat + at.height) || !onCampus(at)) return
  const floor = level ? floorOf(readLevel(level)) : undefined
  const [x, y, z] = way.map(Number)
  const facing = Math.abs(Math.hypot(x, y, z) - 1) < 0.05 && ([x, y, z] satisfies Vec3)
  return level && !floor ? undefined : { ...at, ...(floor && { floor }), ...(facing && { facing }) }
}
