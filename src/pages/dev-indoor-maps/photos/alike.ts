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
import { glanceOf, likeness, type Glance } from './glance'
import { cameraOf, isTrusted, placeOf, sideOf, type LibraryPhoto, type PhotoCamera } from './library'
import type { KnownPoint } from './closer/pairs'
import { cameraFrom, seenTwice, type Seen } from './seenTwice'
import { metresBetween, whereOf } from './walks'

export interface Alike {
  photo: LibraryPhoto
  /** Points found in both. */
  shared: number
  strength: number
}
/** A camera that was worked out, from which photo most of all, and the points it was measured by. */
export interface Solved {
  camera: PhotoCamera
  from: LibraryPhoto
  points: KnownPoint[]
}
type Pictured = { photo: LibraryPhoto; picture: Blob }
type Found = Alike & { of: Pictured; matches: ImageMatch[] }
/** Shown for a person to choose from. */
const MOST = 6

/** How far beyond the phone's own error a photo can stand and still show the same things, metres. */
const REACH = 60
/** Compared with one photo at most, so a long walk ends the same day. */
const COMPARED = 40
/**
 * The same for one that nobody knows the place of: the likeliest at a glance, of all there are. First those that a
 * camera can be worked out from, then a few that can still tell about where it is.
 */
const LIKELIEST = { trusted: 40, others: 20 }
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
 * all near it that may show the same, or with the likeliest of all, for a person to choose from. Of many, each is done with as soon as its camera is found.
 */
export async function findAlike(
  asked: readonly Pictured[],
  among: readonly Pictured[],
  {
    found,
    progress,
    signal,
    first = asked.length > 1,
  }: {
    /** `solved` is its camera, where photos whose cameras are known tell it. */
    found: (id: string, alike: Alike[], solved?: Solved) => void | Promise<void>
    /** With the photo that was compared last, while one is looked up. */
    progress: (share: number, other?: string) => void
    signal: AbortSignal
    /** Goes on to the next photo as soon as a camera is found, and not after all that may show the same. */
    first?: boolean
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
    const glances = new Map<string, Glance>()
    const glance = async ({ photo: { id }, picture }: Pictured) => {
      const known = glances.get(id) ?? glanceOf(await picturePixels(picture))
      glances.set(id, known)
      return known
    }
    /** The likeliest first, so that a camera is found after a few. */
    async function likeliest(one: Pictured, near: readonly Pictured[]) {
      const mine = await glance(one)
      const rated: { other: Pictured; like: number }[] = []
      for (const other of near) {
        signal.throwIfAborted()
        rated.push({ other, like: likeness(mine, await glance(other)) })
      }
      const best = rated.sort((a, b) => b.like - a.like).map(({ other }) => other)
      return [
        ...best.filter(({ photo }) => isTrusted(photo)).slice(0, LIKELIEST.trusted),
        ...best.filter(({ photo }) => !isTrusted(photo)).slice(0, LIKELIEST.others),
      ]
    }
    const shared = async (one: Pictured, other: Pictured) =>
      matcher.match({ reference: await frame(one), target: await frame(other) })
    const view = (id: string, camera: PhotoCamera) =>
      cameraFromEye({ ...sent.get(id)!, exif: NO_TAGS }, spot(camera), camera)

    /** Where the things in a known photo are, worked out once for all the photos like it. */
    const surroundings = new Map<string, ReturnType<typeof seenTwice>>()
    async function around(one: Pictured & { photo: { camera: PhotoCamera } }) {
      const { id, camera } = one.photo
      const done = surroundings.get(id)
      if (done) return done
      const near = among
        .flatMap((other) => {
          const theirs = other.photo.camera
          if (!theirs || !isTrusted(other.photo) || other.photo.level !== one.photo.level) return []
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
        .filter((one) => isTrusted(one.photo))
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
      const camera = cameraFrom(view(photo.id, inOther(from.camera!, photo.camera?.hfov)), seen)
      if (!camera) return
      const { width, height } = sent.get(photo.id)!
      const points = seen.map(({ pixel: [x, y], at }) => ({ x: x / width, y: y / height, at }))
      return { camera: cameraOf(camera), from, points }
    }
    /** What the photo before was like: on a walk, the next one is too. */
    let before = new Set<string>()
    for (const [i, one] of asked.entries()) {
      const { photo } = one
      const alike: Found[] = []
      const all = worthComparing(photo, among)
      // One that nobody knows the place of may be like any of them, and going through them all takes many minutes.
      const near = (first || !whereOf(photo) ? await likeliest(one, all) : all).sort(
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
        progress((i + (j + 1) / near.length) / asked.length, other.photo.id)
        if (first && isTrusted(other.photo) && matches.length >= ENOUGH) solved = await solve(photo, alike)
        if (solved) break
      }
      progress((i + 1) / asked.length)
      const best = alike.sort((a, b) => b.strength - a.strength)
      solved ??= first ? undefined : await solve(photo, best)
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
  const start = cameraFromEye(size(target.pixels), eye, inOther(reference.camera, target.hfov))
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
/** A photo's camera as a start for another photo, whose lens and crop are its own. */
const inOther = (camera: PhotoCamera, hfov = camera.hfov) => ({ ...camera, hfov, shiftX: 0, shiftY: 0 })
const NO_TAGS = { position: null, heading: null, fov: null, takenAt: null, camera: null, altitudeMeters: null }
