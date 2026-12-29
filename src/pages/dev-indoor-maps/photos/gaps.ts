/**
 * Where to stand and which way to look for what no matched photo shows yet. From places along a floor's halls the model
 * is looked at all round; the walls seen from there are cut into small patches, and each patch is held against every
 * photo's camera. The places that would show the most new patches come first. No DOM and no map.
 */
import type { Vec3 } from '@/lib/photoMatching/surfaceProjection'
import type { Storey } from '../mapFloors'
import { inSight, lookAt, SHAPE, sharpness, type PhotoView } from './sight'

const RAD = Math.PI / 180
/** Metres: a patch's side, between two places to stand, from the floor to the eye, and as far as a wall is looked at. */
const PATCH = 0.5
const APART = 2.5
export const EYE_UP = 1.6
const NEAR = 0.7
const REACH = 10
/** Metres over the floor that a patch may be: past a storey it is another floor's, or the outside. */
const [LOWEST, HIGHEST] = [0.1, 3.5]
/** Pixels on a side of the small square picture, and the four ways one is taken in. */
export const LOOK_SIDE = 40
export const LOOK_WAYS = [0, 90, 180, 270]
/** A phone held upright: degrees across and up from the middle, and the kept picture's focal length in pixels. */
const [HALF_WIDE, HALF_HIGH] = [26, 34]
const PHONE = 1650
/** The least that a photo is worth going for, square metres. */
const LEAST_NEW = 4

const turnTo = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180)
/** Degrees between two faces of one wall, as the model has it. */
const SAME_WAY = 10

export interface Stand {
  /** Campus metres of the eye. */
  eye: Vec3
}
export interface Patch {
  at: Vec3
  facing: Vec3
}
/** What a place sees: patches by their number, and which way and how far up they are from it, degrees. */
export interface Outlook {
  stand: Stand
  sees: { patch: number; bearing: number; pitch: number }[]
}
/** A photo to take. */
export interface Shot {
  stand: Stand
  bearing: number
  /** Square metres of wall that it would add. */
  adds: number
}
export interface Gaps {
  floor: Storey
  shots: readonly Shot[]
  /** Square metres of wall seen from the halls, and how much of it a photo shows well. */
  wall: number
  shown: number
}

/** Places along some lines, none within a pace or two of another. */
export function alongLines(lines: readonly (readonly (readonly [number, number])[])[], apart = APART) {
  const taken = new Set<string>()
  const places: [number, number][] = []
  const add = (x: number, z: number) => {
    const key = `${Math.round(x / apart)} ${Math.round(z / apart)}`
    if (taken.has(key)) return
    taken.add(key)
    places.push([x, z])
  }
  for (const line of lines)
    line.forEach(([x, z], i) => {
      add(x, z)
      const next = line[i + 1]
      if (!next) return
      const parts = Math.ceil(Math.hypot(next[0] - x, next[1] - z) / apart)
      for (let k = 1; k < parts; k++) add(x + ((next[0] - x) * k) / parts, z + ((next[1] - z) * k) / parts)
    })
  return places
}

/** The patches of wall seen so far on a floor, each once however many places see it. */
export class Patches {
  readonly all: Patch[] = []
  /** The ways that walls face, degrees, and the patches of each by their place along it and up it. */
  private readonly ways: number[] = []
  private readonly known = new Map<string, { patch: number; depth: number }[]>()

  /** The patch of a wall that a place is on, a new one if none was seen there. The two sides of a wall are two. */
  private patchAt(at: Vec3, facing: Vec3) {
    // Squares of the campus would cut a wall that lies on their edge into twice as many, so each wall has its own.
    const angle = Math.atan2(facing[0], -facing[2]) / RAD
    let way = this.ways.findIndex((known) => turnTo(known, angle) < SAME_WAY)
    if (way < 0) way = this.ways.push(angle) - 1
    const [sin, cos] = [Math.sin(this.ways[way] * RAD), Math.cos(this.ways[way] * RAD)]
    const depth = at[0] * sin - at[2] * cos
    const key = [way, Math.floor((at[0] * cos + at[2] * sin) / PATCH), Math.floor(at[1] / PATCH)].join()
    const here = this.known.get(key) ?? []
    const same = here.find((one) => Math.abs(one.depth - depth) < PATCH / 2)
    if (same) return same.patch
    const patch = this.all.push({ at, facing }) - 1
    this.known.set(key, [...here, { patch, depth }])
    return patch
  }

  /** Adds what a place sees one way, from how far each pixel of a square picture 90 degrees wide sees. */
  look({ stand, sees }: Outlook, way: number, far: Float32Array, side = LOOK_SIDE) {
    const [sin, cos] = [Math.sin(way * RAD), Math.cos(way * RAD)]
    const { eye } = stand
    const point = (i: number, j: number): Vec3 | undefined => {
      const metres = far[j * side + i]
      if (!(metres >= NEAR && metres <= REACH)) return
      const [u, v] = [((i + 0.5) / side) * 2 - 1, ((j + 0.5) / side) * 2 - 1]
      const k = metres / Math.hypot(u, v, 1)
      return [eye[0] + (sin + u * cos) * k, eye[1] - v * k, eye[2] + (-cos + u * sin) * k]
    }
    const mine = new Set(sees.map(({ patch }) => patch))
    for (let j = 0; j < side - 1; j++)
      for (let i = 0; i < side - 1; i++) {
        const [at, across, down] = [point(i, j), point(i + 1, j), point(i, j + 1)]
        if (!at || !across || !down) continue
        const up = at[1] - eye[1] + EYE_UP
        if (up < LOWEST || up > HIGHEST) continue
        const [a, b] = [across, down].map((one) => one.map((value, k) => value - at[k]))
        const facing = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
        const size = Math.hypot(...facing)
        // Floors and ceilings are alike everywhere, and a jump in distance is an edge and not a wall.
        if (!size || Math.abs(facing[1]) / size > 0.5 || Math.max(Math.hypot(...a), Math.hypot(...b)) > 1.5) continue
        const patch = this.patchAt(at, facing.map((value) => value / size) as Vec3)
        if (mine.has(patch)) continue
        mine.add(patch)
        const [dx, dy, dz] = at.map((value, k) => value - eye[k])
        // One that is too small or slanted in the photo would not be shown by it.
        const from = { eye, sharp: PHONE }
        if (sharpness(from, { at, facing: this.all[patch].facing }, Math.hypot(dx, dy, dz)) < SHAPE) continue
        sees.push({
          patch,
          bearing: Math.atan2(dx, -dz) / RAD,
          pitch: Math.atan2(dy, Math.hypot(dx, dz)) / RAD,
        })
      }
  }
}

/** Whether one of the views shows a patch so that its shape can be told. The views are of the patch's own floor. */
export function shownWell(patch: Patch, views: readonly PhotoView[], sight: (view: PhotoView) => Uint16Array) {
  const { at, facing } = patch
  return views.some((view) => {
    const { eye, sharp } = view
    const reach = sharp / SHAPE
    const [dx, dz] = [eye[0] - at[0], eye[2] - at[2]]
    if (dx * dx + dz * dz > reach * reach) return false
    // Not through the wall from its other side: a patch faces away from who saw it.
    if (dx * facing[0] + (eye[1] - at[1]) * facing[1] + dz * facing[2] >= 0) return false
    const look = lookAt(view, at)
    return !!look && sharpness(view, patch, look.far) >= SHAPE && inSight(view, sight(view), look)
  })
}

/** The photos to take, the one that adds the most first, each counted without what those before it show. */
export function bestShots(outlooks: readonly Outlook[], missing: ReadonlySet<number>, most = 12): Shot[] {
  const left = new Set(missing)
  const open = outlooks
    .map(({ stand, sees }) => ({
      stand,
      sees: sees.filter(({ patch, pitch }) => left.has(patch) && Math.abs(pitch) <= HALF_HIGH),
    }))
    .filter(({ sees }) => sees.length)
  const shots: Shot[] = []
  while (shots.length < most) {
    let best: { stand: Stand; bearing: number; patches: number[] } | undefined
    for (const { stand, sees } of open) {
      if (sees.length <= (best?.patches.length ?? 0)) continue
      for (let bearing = 0; bearing < 360; bearing += 15) {
        const patches = sees.flatMap((one) => (turnTo(one.bearing, bearing) <= HALF_WIDE ? [one.patch] : []))
        if (patches.length > (best?.patches.length ?? 0)) best = { stand, bearing, patches }
      }
    }
    if (!best || best.patches.length * PATCH * PATCH < LEAST_NEW) break
    for (const patch of best.patches) left.delete(patch)
    for (const one of open) one.sees = one.sees.filter(({ patch }) => left.has(patch))
    shots.push({ stand: best.stand, bearing: best.bearing, adds: best.patches.length * PATCH * PATCH })
  }
  return shots
}

export const wallArea = (patches: number) => patches * PATCH * PATCH
