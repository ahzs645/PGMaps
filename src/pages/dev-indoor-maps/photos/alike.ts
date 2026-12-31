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
import { cameraOf, floorOf, isTrusted, placeOf, sideOf, type LibraryPhoto, type PhotoCamera } from './library'
import type { KnownPoint } from './closer/pairs'
import { cameraAmid } from './cameraAmid'
import { seenTwice, type Seen } from './seenTwice'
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
/**
 * What counts against a photo when the likeliest are chosen, as if it stood that many metres further off: that it is of
 * another floor, that no camera is worked out from it, and that it looks nothing like the one asked about. A phone is
 * often 10 m out indoors, and the 40 nearest are then of the wrong corridor and all floors. Of 439 photos with two good
 * ones beside them, put 10 m off, the nearest 40 had both for 70%, these for 99%; of 130 with only other days' photos,
 * 72% and 92%. A floor that was noted wrong costs little this way: 90%.
 */
const AWAY = { floor: 10, rough: 20, unlike: 140 }

/** How many of them are looked at to say how alike they are: more pictures took longer and found no more. */
const GLANCED = 200

/** `far` is in metres, with what counts against it but for its looks. */
type Near<P> = { one: P; far: number }
/** The photos with a place that may show the same: near where the phone was, on its side of the walls, the likeliest first. */
export function inReach<P extends { photo: LibraryPhoto }>(asked: LibraryPhoto, among: readonly P[]): Near<P>[] {
  const at = whereOf(asked)
  const side = sideOf(asked)
  const floor = floorOf(asked.level)
  return among
    .flatMap((one) => {
      const place = placeOf(one.photo)
      if (one.photo.id === asked.id || !place || one.photo.pano) return []
      const theirs = sideOf(one.photo)
      if (side !== 'unknown' && theirs !== 'unknown' && side !== theirs) return []
      const metres = at ? metresBetween(at, place) : 0
      if (metres > REACH + (asked.phone?.error ?? 0)) return []
      const level = floorOf(one.photo.level)
      const elsewhere = floor && level && floor !== level ? AWAY.floor : 0
      return [{ one, far: metres + elsewhere + (isTrusted(one.photo) ? 0 : AWAY.rough) }]
    })
    .sort((a, b) => a.far - b.far)
    .slice(0, at ? GLANCED : undefined)
}
/** The ones of those worth comparing point by point, the likeliest first. `like` is 1 for the same picture. */
export function worthComparing<P extends { photo: LibraryPhoto }>(
  asked: LibraryPhoto,
  near: readonly Near<P>[],
  like: (one: P) => number,
): P[] {
  const rated = near
    .map(({ one, far }) => ({ one, far: far - AWAY.unlike * like(one) }))
    .sort((a, b) => a.far - b.far)
    .map(({ one }) => one)
  if (whereOf(asked)) return rated.slice(0, COMPARED)
  return [
    ...rated.filter(({ photo }) => isTrusted(photo)).slice(0, LIKELIEST.trusted),
    ...rated.filter(({ photo }) => !isTrusted(photo)).slice(0, LIKELIEST.others),
  ]
}

/** Photos of a photo's own surroundings: far enough apart to measure between, near enough to show the same things. */
const APART = [0.3, 10] as const
const TURNED = 60
const AROUND = 6
/** The likeliest few that a camera is worked out from. */
const TRIED = 5
/** What each picture looks like at a glance, for as long as the picture is held. */
const glances = new WeakMap<Blob, Glance>()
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
    const glance = async ({ picture }: Pictured) => {
      const known = glances.get(picture) ?? glanceOf(await picturePixels(picture))
      glances.set(picture, known)
      return known
    }
    /** All it is to be compared with. */
    async function likeliest(one: Pictured, share: number) {
      const near = inReach(one.photo, among)
      const mine = await glance(one)
      const like = new Map<Pictured, number>()
      for (const { one: other } of near) {
        signal.throwIfAborted()
        like.set(other, likeness(mine, await glance(other)))
        progress(share, other.photo.id)
      }
      return worthComparing(one.photo, near, (other) => like.get(other)!)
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
    /**
     * Its camera, from the points it shares with known photos, taken together. Only photos of one floor are: floors that
     * look alike would each pull the camera their way. The floor that the most points agree on is the photo's.
     */
    async function solve(photo: LibraryPhoto, alike: readonly Found[]) {
      const known = alike.filter((one) => isTrusted(one.photo)).sort((a, b) => b.shared - a.shared)
      let best: (Solved & { agree: number }) | undefined
      for (const floor of new Set(known.map(({ photo: { level } }) => level))) {
        const seen: Seen[] = []
        const measured = known.filter((one) => one.photo.level === floor).slice(0, TRIED)
        for (const { photo: from, of, matches } of measured) {
          const { lookup } = await around({ ...of, photo: { ...from, camera: from.camera! } })
          for (const [mine, theirs] of matches) {
            const at = lookup(theirs)
            if (at) seen.push({ pixel: mine, at })
          }
        }
        if (seen.length < ENOUGH) continue
        const from = measured[0].photo
        const fit = cameraAmid(view(photo.id, inOther(from.camera!, photo.camera?.hfov)), seen)
        if (!fit?.sound || fit.agree <= (best?.agree ?? 0)) continue
        const { width, height } = sent.get(photo.id)!
        const points = seen.map(({ pixel: [x, y], at }) => ({ x: x / width, y: y / height, at }))
        best = { camera: cameraOf(fit.camera), from, points, agree: fit.agree }
      }
      return best
    }
    /** What the photo before was like: on a walk, the next one is too. */
    let before = new Set<string>()
    for (const [i, one] of asked.entries()) {
      const { photo } = one
      const alike: Found[] = []
      const near = (await likeliest(one, i / asked.length)).sort(
        (a, b) => Number(before.has(b.photo.id)) - Number(before.has(a.photo.id)),
      )
      let solved: Solved | undefined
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
