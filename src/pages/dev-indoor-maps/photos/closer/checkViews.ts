/**
 * Holds many photos against the model that is open beside one of them, for `npm run photo-corrections -- check`, which
 * calls this in the page (`docs/indoor-maps.md`, **Check many photos at once**). It keeps nothing and sends nothing.
 */
import type { ResolvedLight } from '@/lib/engines/conditions'
import { liesOf, type Lies, type PhotoEdges } from '@/lib/photoMatching/lineFit'
import { surfaceCamera } from '@/lib/photoMatching/surfaceProjection'
import { cameraFromEye, type Camera } from '../../campusPhoto'
import { spot } from '../../campusShot'
import type { ModelPicture } from '../../walk/ModelPicture'
import { metres, placeOf } from '../../walk/outdoors'
import { monthOf, sameCamera, type LibraryPhoto, type PhotoCamera } from '../library'
import { linePlaces, viewFit, type ViewFit } from './lineCheck'
import { edgesOf, fittedLines, linesSeen, lineView, snapToLines, type Fitted, type LineModel } from './lineLook'
import { modelImage } from './modelImage'

interface InUse {
  model: LineModel
  picture: ModelPicture
  light: ResolvedLight
}
/** On the window and not in this module: after an edit, the dev server gives the page a copy of the module of its own. */
const shared = globalThis as { campusInUse?: InUse }
/** The window beside the model says what it has open. */
export function nowInUse(next: InUse | undefined) {
  shared.campusInUse = next
}
export function isReady(indoors: boolean) {
  const model = shared.campusInUse?.model
  return !!model?.outdoors && !!model.indoors === indoors && (!indoors || !!model.inside)
}

export interface CheckedView extends ViewFit {
  id: string
  /** The camera near it that fits best, where that was asked and one was found. */
  better?: { share: number; clear: boolean; camera: PhotoCamera }
  /** Why there is nothing to say of it. */
  not?: string
}
const NO_TAGS = { position: null, heading: null, fov: null, takenAt: null, camera: null, altitudeMeters: null }
const poseOf = ({ width = 3, height = 4 }: LibraryPhoto, camera: PhotoCamera) =>
  cameraFromEye({ width, height, exif: NO_TAGS }, spot(camera), camera)

/** What snow lies on, and the months in which it may. */
const GROUND = new Set(['paths', 'roads', 'crosswalks', 'curbs'])
const mayHaveSnow = (month = 7) => month >= 11 || month <= 3

const places = linePlaces()
/** What this page's photos said, for the page that puts all of them together. */
export const { votes, join } = places
export const placesOff = (...asked: Parameters<typeof places.off>) =>
  places.off(...asked).map(({ at, ...place }) => {
    const [lng, lat] = placeOf(at[0], at[2])
    return { ...place, lng, lat, height: at[1] }
  })

/** One after another: the model draws for one at a time. `fits` is the share from which a photo has a say on places. */
export async function checkViews(
  photos: readonly LibraryPhoto[],
  { pictures, nearby = false, fits = 0.35 }: { pictures: string; nearby?: boolean; fits?: number },
): Promise<CheckedView[]> {
  const out: CheckedView[] = []
  const nothing = { share: 0, points: 0, layers: {} }
  for (const photo of photos) {
    const { id, camera } = photo
    const inUse = shared.campusInUse
    if (!inUse || !camera) throw Error('Open the model beside a photo of this floor first.')
    const { model } = inUse
    const pose = poseOf(photo, camera)
    let edges: PhotoEdges
    try {
      edges = await edgesOf(pictures + encodeURIComponent(id), pose)
    } catch {
      out.push({ id, ...nothing, not: 'Its picture did not open.' })
      continue
    }
    const seen = linesSeen(model, lineView(pose)).map((point) => ({ ...point, lies: liesOf(edges, point) }))
    const fit = viewFit(seen)
    const clear = mayHaveSnow(monthOf(photo)) ? seen.filter(({ layer }) => !GROUND.has(layer)) : seen
    if (fit.share >= fits) places.add(id, fit.share, clear)
    const found = nearby ? await snapToLines(edges, model, pose, new AbortController().signal) : undefined
    out.push({
      id,
      ...fit,
      ...(found &&
        !sameCamera(found.camera, camera) && {
          better: { share: found.after, clear: found.clear, camera: found.camera },
        }),
    })
  }
  return out
}

const COLOURS: Record<Lies, string> = { on: '#00d08a', near: '#fbbf24', off: '#ef4444' }
function drawLines(context: CanvasRenderingContext2D, { paths, width }: Fitted, wide: number) {
  context.save()
  context.scale(wide / width, wide / width)
  context.lineCap = 'round'
  for (const lies of ['off', 'near', 'on'] as const) {
    context.strokeStyle = COLOURS[lies]
    context.lineWidth = 1.6
    context.stroke(new Path2D(paths[lies]))
  }
  context.restore()
}
interface Mark {
  lng: number
  lat: number
  height: number
  /** Metres across. */
  size: number
}
/** A ring round a place of the model. */
function drawMark(context: CanvasRenderingContext2D, pose: Camera, { lng, lat, height, size }: Mark) {
  const { transform, pixel } = surfaceCamera(lineView(pose))
  const [x, z] = metres.at([lng, lat])
  const seen = transform(x, height, z)
  if (seen[2] < 0.1) return
  const scale = pose.width / lineView(pose).pose.width
  const [u, v] = pixel(seen)
  context.strokeStyle = '#f0f'
  context.lineWidth = 3
  context.beginPath()
  context.arc(u * scale, v * scale, Math.min(150, Math.max(24, ((size / 2) * pose.focalPx) / seen[2])), 0, 7)
  context.stroke()
}
/** A photo, the same with the lines by how they lie on it, and the model from there, side by side, as a JPEG's data URL. */
export async function pictureOf(
  photo: LibraryPhoto,
  { pictures, high = 520, camera = photo.camera, words = '', mark }: { pictures: string; high?: number; camera?: PhotoCamera; words?: string; mark?: Mark }, // prettier-ignore
) {
  const inUse = shared.campusInUse
  if (!inUse || !camera) throw Error('Open the model beside a photo of this floor first.')
  const { model, picture, light } = inUse
  const whole = poseOf(photo, camera)
  const wide = Math.round((high * whole.width) / whole.height)
  const pose: Camera = { ...whole, width: wide, height: high, focalPx: (whole.focalPx * high) / whole.height }
  const source = pictures + encodeURIComponent(photo.id)
  const bitmap = await createImageBitmap(await (await fetch(source)).blob())
  const lines = fittedLines(await edgesOf(source, whole), linesSeen(model, lineView(whole)))
  const sheet = document.createElement('canvas')
  sheet.width = 3 * wide + 8
  sheet.height = high + 22
  const context = sheet.getContext('2d')
  if (!context) throw Error('This browser could not draw the sheet.')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, sheet.width, sheet.height)
  context.fillStyle = '#111'
  context.font = '14px sans-serif'
  context.fillText(`${words}  ${Math.round(100 * lines.share)}% of the lines on an edge`, 4, 16)
  context.translate(0, 22)
  context.drawImage(bitmap, 0, 0, wide, high)
  if (mark) drawMark(context, pose, mark)
  context.translate(wide + 4, 0)
  context.drawImage(bitmap, 0, 0, wide, high)
  drawLines(context, lines, wide)
  context.translate(wide + 4, 0)
  context.drawImage(modelImage(picture, pose, { indoors: model.indoors, light }), 0, 0)
  if (mark) drawMark(context, pose, mark)
  bitmap.close()
  return sheet.toDataURL('image/jpeg', 0.82)
}
