/**
 * Finds where a photo was taken from the photos that already have a place: the ones that show the same things, by the
 * photo matcher the match page uses, and then the camera itself where the campus model gives those things a depth, or
 * where two photos whose cameras are known show them from different places (`seenTwice.ts`).
 */
import { openPhotoFeatureMatcher } from '@/lib/photoMatching/photoFeatureClient'
import { overlapStrength } from '@/lib/photoMatching/photoFeatureGeometry'
import type { ImageMatch } from '@/lib/photoMatching/photoOverlap'
import { resizedCamera, surfaceDepth } from '@/lib/photoMatching/surfaceProjection'
import { matchNeighbours } from '../campusOverlap'
import { cameraFromEye } from '../campusPhoto'
import { picturePixels } from '../campusPhotoFile'
import type { Model } from '../campusPhotoScene'
import { spot } from '../campusShot'
import { cameraOf, placeOf, sideOf, type LibraryPhoto, type PhotoCamera } from './library'
import { cameraFrom, seenTwice, type Seen } from './seenTwice'
import { metresBetween, whereOf } from './walks'

export interface Alike {
  photo: LibraryPhoto
  /** Points found in both. */
  shared: number
  strength: number
}
type Pictured = { photo: LibraryPhoto; picture: Blob }
type Found = Alike & { of: Pictured; matches: ImageMatch[] }
/** Shown for a person to choose from. */
const MOST = 6

/** How far beyond the phone's own error a photo can stand and still show the same things, metres. */
const REACH = 60
/** Compared with one photo at most, so a long walk ends the same day. */
const COMPARED = 40
/** The matched photos worth comparing one with: the nearest to where the phone was, and on its side of the walls. */
export function worthComparing<P extends { photo: LibraryPhoto }>(asked: LibraryPhoto, among: readonly P[]): P[] {
  const at = whereOf(asked)
  const side = sideOf(asked)
  return among
    .flatMap((one) => {
      const place = placeOf(one.photo)
      if (one.photo.id === asked.id || !place || one.photo.pano) return []
      const theirs = sideOf(one.photo)
      if (side !== 'unknown' && theirs !== 'unknown' && side !== theirs) return []
      const metres = at ? metresBetween(at, place) : 0
      return metres <= REACH + (asked.phone?.error ?? 0) ? [{ one, metres }] : []
    })
    .sort((a, b) => a.metres - b.metres)
    .slice(0, at ? COMPARED : undefined)
    .map(({ one }) => one)
}

/** Only a camera found with care is measured from. One worked out from others is not, or their errors would add up. */
const isKnown = ({ check, camera }: LibraryPhoto) => !!camera && (check === 'good' || check === 'checked')
/** Photos of a photo's own surroundings: far enough apart to measure between, near enough to show the same things. */
const APART = [0.3, 10] as const
const TURNED = 60
const AROUND = 6
/** The likeliest few that a camera is worked out from. */
const TRIED = 5
/** Points two photos must share for there to be enough to measure from. */
const ENOUGH = 12

/**
 * Looks each photo up among the ones that have a place, and gives what it finds as it goes. One alone is compared with
 * all that may show the same, for a person to choose from. Of many, each is done with as soon as its camera is found.
 */
export async function findAlike(
  asked: readonly Pictured[],
  among: readonly Pictured[],
  {
    found,
    progress,
    signal,
  }: {
    /** `solved` is its camera, where photos whose cameras are known tell it. */
    found: (id: string, alike: Alike[], solved?: { camera: PhotoCamera; from: LibraryPhoto }) => void | Promise<void>
    progress: (share: number) => void
    signal: AbortSignal
  },
): Promise<void> {
  const matcher = openPhotoFeatureMatcher(signal)
  try {
    // The matcher keeps what it read of each photo it was sent.
    const sent = new Map<string, { width: number; height: number }>()
    const frame = async ({ photo: { id }, picture }: Pictured) => {
      if (sent.has(id)) return { key: id }
      const pixels = await picturePixels(picture)
      sent.set(id, { width: pixels.width, height: pixels.height })
      return { key: id, pixels }
    }
    const shared = async (one: Pictured, other: Pictured) =>
      matcher.match({ reference: await frame(one), target: await frame(other) })
    const view = (id: string, camera: PhotoCamera, hfov = camera.hfov) =>
      cameraFromEye({ ...sent.get(id)!, exif: NO_TAGS }, spot(camera), { ...camera, hfov })

    /** Where the things in a known photo are, worked out once for all the photos like it. */
    const surroundings = new Map<string, ReturnType<typeof seenTwice>>()
    async function around(one: Pictured & { photo: { camera: PhotoCamera } }) {
      const { id, camera } = one.photo
      const done = surroundings.get(id)
      if (done) return done
      const near = among
        .flatMap((other) => {
          const theirs = other.photo.camera
          if (!theirs || !isKnown(other.photo) || other.photo.level !== one.photo.level) return []
          const metres = metresBetween(camera, theirs)
          const turned = Math.abs(((theirs.bearing - camera.bearing + 540) % 360) - 180)
          return metres >= APART[0] && metres <= APART[1] && turned <= TURNED ? [{ other, theirs, metres }] : []
        })
        .sort((a, b) => a.metres - b.metres)
        .slice(0, AROUND)
      const others = []
      for (const { other, theirs } of near) {
        signal.throwIfAborted()
        const { matches } = await shared(one, other)
        others.push({ camera: view(other.photo.id, theirs), matches })
      }
      const seen = seenTwice(view(id, camera), others)
      surroundings.set(id, seen)
      return seen
    }
    /** Its camera, from the points it shares with known photos, taken together. */
    async function solve(photo: LibraryPhoto, alike: readonly Found[]) {
      const known = alike
        .filter((one) => isKnown(one.photo))
        .sort((a, b) => b.shared - a.shared)
        .slice(0, TRIED)
      const seen: Seen[] = []
      for (const { photo: from, of, matches } of known) {
        const { lookup } = await around({ ...of, photo: { ...from, camera: from.camera! } })
        for (const [mine, theirs] of matches) {
          const at = lookup(theirs)
          if (at) seen.push({ pixel: mine, at })
        }
      }
      if (seen.length < ENOUGH) return
      const from = known[0].photo
      const camera = cameraFrom(view(photo.id, from.camera!, photo.camera?.hfov), seen)
      return camera ? { camera: cameraOf(camera), from } : undefined
    }
    /** What the photo before was like: on a walk, the next one is too. */
    let before = new Set<string>()
    for (const [i, one] of asked.entries()) {
      const { photo } = one
      const alike: Found[] = []
      const near = worthComparing(photo, among).sort(
        (a, b) => Number(before.has(b.photo.id)) - Number(before.has(a.photo.id)),
      )
      let solved: Awaited<ReturnType<typeof solve>>
      for (const [j, other] of near.entries()) {
        signal.throwIfAborted()
        const overlap = await shared(one, other)
        const { matches } = overlap
        if (matches.length)
          alike.push({
            photo: other.photo,
            shared: matches.length,
            strength: overlapStrength(overlap),
            of: other,
            matches,
          })
        progress((i + (j + 1) / near.length) / asked.length)
        if (asked.length > 1 && isKnown(other.photo) && matches.length >= ENOUGH) solved = await solve(photo, alike)
        if (solved) break
      }
      progress((i + 1) / asked.length)
      const best = alike.sort((a, b) => b.strength - a.strength)
      solved ??= asked.length > 1 ? undefined : await solve(photo, best)
      if (best.length) before = new Set(best.map(({ photo: other }) => other.id))
      await found(
        photo.id,
        best
          .slice(0, MOST)
          .map(({ photo: other, shared: points, strength }) => ({ photo: other, shared: points, strength })),
        solved,
      )
    }
  } finally {
    matcher.close()
  }
}

/**
 * The camera of a photo taken outdoors, from one alike whose camera is known. Null when the model cannot tell it.
 * `agrees` when points left out of the fit land where they should too.
 */
export async function cameraFromAlike(
  model: Model,
  target: { pixels: ImageData; hfov?: number },
  reference: { pixels: ImageData; camera: PhotoCamera },
  signal: AbortSignal,
): Promise<{ camera: PhotoCamera; agrees: boolean } | null> {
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
  return result?.pose ? { camera: cameraOf(result.pose), agrees: result.agrees } : null
}
const NO_TAGS = { position: null, heading: null, fov: null, takenAt: null, camera: null, altitudeMeters: null }
