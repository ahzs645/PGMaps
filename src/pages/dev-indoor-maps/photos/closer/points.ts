/**
 * The points between a photo and what is beside it, as a person has them after taking some away, moving some and adding
 * their own; and the camera that they give the photo. No DOM.
 *
 * Placing a camera by pinning things of a picture to a model is what KeenTools PinTool and PinSolver do. This is written
 * for PGMaps from published methods on its own solver (`controlPose.ts`); their code was not opened.
 */
import { fitControlPose, type Unknown, type UnknownSpec } from '@/lib/photoMatching/controlPose'
import { pointInRing } from '@/lib/geo/pointInRing'
import { seededRandom } from '@/lib/seededRandom'
import { localOffset } from '@/lib/photoMatching/photoPose'
import { cameraOf, type PhotoCamera } from '../library'
import { cameraFrom } from '../seenTwice'
import { AGREES, middle, pointErrors, viewOf, type KnownPoint, type PairPoints, type Size } from './pairs'

/** Shares of a picture from its left and top. */
export interface Share {
  x: number
  y: number
}
export interface PairedPoint {
  id: string
  /** In the open photo. */
  a: Share
  /** In the other picture. One of the model has it only while the model shows it. */
  b?: Share
  /** Its place on the campus, for one that is on the model. */
  at?: KnownPoint['at']
  /** A person put it there, or moved it. */
  own?: boolean
}
/** Which end of a point: in the open photo, or beside it. */
export type End = 'a' | 'b'

export const pointsFrom = ({ matches, sizes: [one, other] }: PairPoints): PairedPoint[] =>
  matches.map(([[ax, ay], [bx, by]], i) => ({
    id: `${i}`,
    a: { x: ax / one.width, y: ay / one.height },
    b: { x: bx / other.width, y: by / other.height },
  }))
/** The same as the pair's own, for those that are in both. */
export const pairFrom = (points: readonly PairedPoint[], sizes: PairPoints['sizes']): PairPoints => ({
  sizes,
  matches: points.map(({ a, b = a }) => [
    [a.x * sizes[0].width, a.y * sizes[0].height],
    [b.x * sizes[1].width, b.y * sizes[1].height],
  ]),
})

/** Those with an end inside a loop that was drawn. `place` puts an end where it is on the screen. */
export const inLoop = (
  points: readonly PairedPoint[],
  loop: readonly (readonly [number, number])[],
  place: (end: End, at: Share) => readonly [number, number],
) =>
  points.flatMap(({ id, a, b }) =>
    pointInRing(...place('a', a), loop) || (b && pointInRing(...place('b', b), loop)) ? [id] : [],
  )

/** Fewer than these turn the camera and leave it at its place. */
const STANDS = 3
/** From this many on, it can also be told how wide the lens is. */
const LENS = 6
/** From this many on, some may be wrong and the rest still tell which. */
const MANY = 12
/** More than these add time and nothing else. */
const MOST = 80
/** With less than this share in agreement, cameras are also tried from a few points each: so many times, so many points. */
const CLEAR = 0.8
const DRAWS = 40
const DRAWN = 4
/** How far it may be from its start: metres over the ground and up, degrees of roll and of the lens. */
const HELD: [Unknown, number][] = [
  ['east', 5],
  ['north', 5],
  ['up', 0.6],
  ['roll', 5],
  ['hfov', 4],
]

export interface Fit {
  camera: PhotoCamera
  /** Degrees that each point is from where this camera has it. */
  off: number[]
  /** How many it is right for. */
  agree: number
  /** Enough of them agree for it to be the camera, and not one that fits a few by chance. */
  sound: boolean
  /** What it does to the camera it started from. */
  metres: number
  turned: number
}

/** The camera that puts known things where a photo shows them, from one near it. None from a single point. */
export function cameraOn(start: PhotoCamera, size: Size, points: readonly KnownPoint[]): Fit | undefined {
  if (points.length < 2) return
  const { width, height } = size
  const from = viewOf(start, size)
  const offFor = (view: typeof from) => points.map((one) => pointErrors(view, [one])[0]?.off ?? 180)
  const solve = (some: readonly KnownPoint[]) => {
    const step = Math.max(1, some.length / MOST)
    const pairs = some
      .filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step))
      .map(({ x, y, at }, i) => ({ id: `${i}`, pixel: [x * width, y * height] as [number, number], ...at }))
    const now: Partial<Record<Unknown, number>> = { roll: from.roll, hfov: from.hfov }
    const unknowns: Partial<Record<Unknown, UnknownSpec>> = Object.fromEntries(
      HELD.map(([name, tolerance]) => [
        name,
        some.length < (name === 'hfov' ? LENS : STANDS)
          ? { mode: 'fixed' }
          : { mode: 'prior', value: now[name] ?? 0, tolerance },
      ]),
    )
    return fitControlPose({ start: from, pairs, unknowns, pixelSigma: width / 500 })?.pose
  }
  /** Wrong points count alike however far off they are, so that they do not pull at the camera. */
  const wrongness = (off: readonly number[]) => off.reduce((sum, one) => sum + Math.min(1, one / AGREES) ** 2, 0)
  let best: { view: typeof from; off: number[]; wrong: number } | undefined
  const consider = (view: typeof from) => {
    const off = offFor(view)
    const wrong = wrongness(off)
    if (!best || wrong < best.wrong) best = { view, off, wrong }
    return off
  }
  const many = points.length >= MANY
  const guess = many
    ? cameraFrom(
        from,
        points.map(({ x, y, at }) => ({ pixel: [x * width, y * height], at })),
      )?.camera
    : null
  // From each guess, those that are far off are left out and it is worked out again. The best of all is kept.
  const improve = (first: typeof from) => {
    let off = consider(first)
    for (let round = 0; round < 5 && points.length >= LENS; round++) {
      const limit = Math.max(round < 2 ? 1.5 * AGREES : AGREES, (round < 2 ? 2.5 : 0) * (middle(off) ?? 0))
      const near = points.filter((_, i) => off[i] <= limit)
      const next = near.length >= STANDS && solve(near)
      if (!next) break
      off = consider(next)
    }
  }
  for (const first of [solve(points), guess, many ? from : null]) if (first) improve(first)
  // Many wrong ones can hide which are right. A few at a time, some of the draws have none of them.
  if (many && best && best.off.filter((one) => one <= AGREES).length < CLEAR * points.length) {
    const random = seededRandom(points.length)
    const draws = Array.from({ length: DRAWS }, () => {
      const view = solve(Array.from({ length: DRAWN }, () => points[Math.floor(random() * points.length)]))
      return view && { view, wrong: wrongness(offFor(view)) }
    }).filter((one) => !!one)
    for (const { view } of draws.sort((a, b) => a.wrong - b.wrong).slice(0, 2)) improve(view)
  }
  if (!best) return
  const { view, off } = best
  const agree = off.filter((one) => one <= AGREES).length
  const [east, north, up] = localOffset(from, view.lng, view.lat, view.altitudeMeters)
  const turn = ((view.bearing - from.bearing + 540) % 360) - 180
  return {
    camera: cameraOf(view),
    off,
    agree,
    sound: agree >= Math.max(3, points.length / 2),
    metres: Math.hypot(east, north, up),
    turned: Math.hypot(turn * Math.cos((view.pitch * Math.PI) / 180), view.pitch - from.pitch),
  }
}
