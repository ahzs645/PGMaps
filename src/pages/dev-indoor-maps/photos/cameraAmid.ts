/**
 * The camera of a photo from things whose places are known, when a good part of them is wrong: things matched between
 * photos often are, and a fit that has to suit them all then suits none. Cameras are worked out from a few things at a time;
 * the one that most of the others agree with is kept and worked out again from those (random sample consensus: Fischler
 * and Bolles, CACM 24(6), 1981, with the capped loss of Torr and Zisserman, CVIU 78(1), 2000). No DOM.
 */
import { fitControlPose, type ControlPair, type Unknown, type UnknownSpec } from '@/lib/photoMatching/controlPose'
import type { OverlapCamera } from '@/lib/photoMatching/photoOverlap'
import { localOffset, projectToPhoto } from '@/lib/photoMatching/photoPose'
import { seededRandom } from '@/lib/seededRandom'
import type { Seen } from './seenTwice'

/** One thing counts in each part of the picture: this many across. */
const ACROSS = 20
/** How far from where the camera has it a thing may be, as a share of the picture's width. */
const AGREES = 0.01
const DRAWS = 200
const DRAWN = 4
/** How far the camera may be from the one it starts from: metres over the ground and up, degrees of roll and of the lens. */
const near = (lens: number): Partial<Record<Unknown, UnknownSpec>> => ({
  east: { mode: 'prior', value: 0, tolerance: 8 },
  north: { mode: 'prior', value: 0, tolerance: 8 },
  up: { mode: 'prior', value: 0, tolerance: 1 },
  hfov: { mode: 'prior', value: lens, tolerance: 4 },
})

/** What it takes to be the camera, and not one that suits a few things by chance. */
const SOUND = { agree: 20, share: 0.3, metres: 0.75, degrees: 3 }

export interface Amid {
  camera: OverlapCamera
  /** Parts of the picture where a thing is where it should be, and where there is one at all. */
  agree: number
  of: number
  /** How far apart the cameras are that the two halves of the picture give by themselves, metres and degrees. */
  halves?: { metres: number; degrees: number }
  /** Good enough to be taken as the photo's camera. */
  sound: boolean
}

export function cameraAmid(start: OverlapCamera & { hfov: number }, seen: readonly Seen[]): Amid | null {
  const cell = start.width / ACROSS
  const parts = new Map<string, ControlPair>()
  for (const { pixel, at } of seen) {
    const key = `${Math.floor(pixel[0] / cell)} ${Math.floor(pixel[1] / cell)}`
    if (!parts.has(key)) parts.set(key, { id: key, pixel, ...at })
  }
  const pairs = [...parts.values()]
  if (pairs.length < 8) return null
  const limit = AGREES * start.width
  const fit = (some: ControlPair[], from = start) =>
    fitControlPose({ start: from, pairs: some, unknowns: near(start.hfov), pixelSigma: start.width / 300 })?.pose as
      | (OverlapCamera & { hfov: number })
      | undefined
  const offs = (view: OverlapCamera) =>
    pairs.map(({ lng, lat, elevation, pixel }) => {
      const at = projectToPhoto(view, lng, lat, elevation)
      return at ? Math.hypot(at.x - pixel[0], at.y - pixel[1]) : Infinity
    })
  const loss = (off: number[]) => off.reduce((sum, one) => sum + Math.min(1, one / limit) ** 2, 0)
  const random = seededRandom(pairs.length)
  let best: { view: OverlapCamera & { hfov: number }; off: number[]; loss: number } | undefined
  const consider = (view?: OverlapCamera & { hfov: number }) => {
    if (!view) return
    const off = offs(view)
    const one = { view, off, loss: loss(off) }
    if (!best || one.loss < best.loss) best = one
  }
  for (let draw = 0; draw < DRAWS; draw++) {
    const some = new Set(Array.from({ length: DRAWN }, () => pairs[Math.floor(random() * pairs.length)]))
    if (some.size === DRAWN) consider(fit([...some]))
  }
  for (let round = 0; best && round < 6; round++) {
    const before: number = best.loss
    const wide = round < 2 ? 2 * limit : limit
    const agreeing = pairs.filter((_, i) => best!.off[i] <= wide)
    if (agreeing.length < DRAWN) break
    consider(fit(agreeing, best.view))
    if (round > 1 && best.loss >= before) break
  }
  if (!best) return null
  const good = pairs.filter((_, i) => best!.off[i] <= limit)
  const { view } = best
  const sides = [0, 1].map((side) => {
    const x = good.map(({ pixel }) => pixel[0]).sort((a, b) => a - b)[good.length >> 1]
    const some = good.filter(({ pixel }) => Number(pixel[0] >= x) === side)
    return some.length >= DRAWN ? fit(some, view) : undefined
  })
  const [a, b] = sides
  const halves = a &&
    b && {
      metres: Math.hypot(...localOffset(a, b.lng, b.lat, b.altitudeMeters)),
      degrees: Math.hypot(((a.bearing - b.bearing + 540) % 360) - 180, a.pitch - b.pitch),
    }
  const sound =
    good.length >= SOUND.agree &&
    good.length >= SOUND.share * pairs.length &&
    !!halves &&
    halves.metres <= SOUND.metres &&
    halves.degrees <= SOUND.degrees
  return { camera: view, agree: good.length, of: pairs.length, ...(halves && { halves }), sound }
}
