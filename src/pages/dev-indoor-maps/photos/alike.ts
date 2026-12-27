/**
 * Finds where a photo was taken from the photos that already have a place: the ones that show the same things, by the
 * photo matcher the match page uses, and then the camera itself where the campus model gives those things a depth.
 */
import { openPhotoFeatureMatcher } from '@/lib/photoMatching/photoFeatureClient'
import { overlapStrength } from '@/lib/photoMatching/photoFeatureGeometry'
import { resizedCamera, surfaceDepth } from '@/lib/photoMatching/surfaceProjection'
import { matchNeighbours } from '../campusOverlap'
import { cameraFromEye } from '../campusPhoto'
import { picturePixels } from '../campusPhotoFile'
import type { Model } from '../campusPhotoScene'
import { spot } from '../campusShot'
import { cameraOf, type LibraryPhoto, type PhotoCamera } from './library'

export interface Alike {
  photo: LibraryPhoto
  /** Points found in both. */
  shared: number
  strength: number
}
/** Shown for a person to choose from. */
const MOST = 6

/** Looks each photo up among the ones that have a place, and gives what it finds as it goes. */
export async function findAlike(
  asked: readonly { id: string; picture: Blob }[],
  among: readonly { photo: LibraryPhoto; picture: Blob }[],
  {
    found,
    progress,
    signal,
  }: { found: (id: string, alike: Alike[]) => void; progress: (share: number) => void; signal: AbortSignal },
): Promise<void> {
  const matcher = openPhotoFeatureMatcher(signal)
  try {
    // The matcher keeps what it read of each photo it was sent.
    const sent = new Set<string>()
    const frame = async (id: string, picture: Blob) => {
      if (sent.has(id)) return { key: id }
      const pixels = await picturePixels(picture)
      sent.add(id)
      return { key: id, pixels }
    }
    for (const [i, { id, picture }] of asked.entries()) {
      const alike: Alike[] = []
      for (const [j, other] of among.entries()) {
        signal.throwIfAborted()
        if (other.photo.id !== id) {
          const overlap = await matcher.match({
            reference: await frame(id, picture),
            target: await frame(other.photo.id, other.picture),
          })
          const shared = overlap.matches.length
          if (shared) alike.push({ photo: other.photo, shared, strength: overlapStrength(overlap) })
        }
        progress((i + (j + 1) / among.length) / asked.length)
      }
      found(id, alike.sort((a, b) => b.strength - a.strength).slice(0, MOST))
    }
  } finally {
    matcher.close()
  }
}

/** The camera of a photo taken outdoors, from one alike whose camera is known. Null when the model cannot tell it. */
export async function cameraFromAlike(
  model: Model,
  target: { pixels: ImageData; hfov?: number },
  reference: { pixels: ImageData; camera: PhotoCamera },
  signal: AbortSignal,
): Promise<PhotoCamera | null> {
  const size = (pixels: ImageData) => ({ width: pixels.width, height: pixels.height, exif: NO_TAGS })
  const eye = spot(reference.camera)
  const known = cameraFromEye(size(reference.pixels), eye, reference.camera)
  const start = cameraFromEye(size(target.pixels), eye, {
    ...reference.camera,
    hfov: target.hfov ?? reference.camera.hfov,
  })
  const view = { eye: model.point(eye), pose: resizedCamera(known, reference.pixels) }
  const depth = surfaceDepth({ positions: model.drawing.positions, indices: model.drawing.indices }, view)
  const [result] = await matchNeighbours(
    {
      reference: { i: 0, pixels: reference.pixels, pose: known },
      targets: [{ i: 1, pixels: target.pixels, pose: start }],
      origin: model.origin,
      eye: view.eye,
      depth,
    },
    signal,
  )
  return result?.pose ? cameraOf(result.pose) : null
}
const NO_TAGS = { position: null, heading: null, fov: null, takenAt: null, camera: null, altitudeMeters: null }
