/**
 * The signs, boards and maps outdoors as solids, each built from its own mark: moving or turning one in the editor
 * moves what stands there. What is painted on them, and their boards and posts, are the designs of `signs/`, which the
 * Signs page edits; here is how a design stands up, and the few frames that no block can build. Sizes come from street
 * photos, the 2024 lidar survey and the campus splats (docs/indoor-maps.md, "The signs").
 */
import type { CampusMark } from './campusMarks'
import { BURIED } from './courtyard'
import { layersOf, rgbOf, trianglesOf, type Bounds, type SignDesign, type Spot } from './signs/signArt'
import { designOf } from './signs/signDesigns'
import { bar, keptColour, placed, slab, type Piece, type RGB, type Vector } from './solids'
import type { StandingThing } from './standing'

const PALE: RGB = [196, 214, 196]
const DEEP: RGB = [24, 74, 56]
const BRICK: RGB = [190, 78, 42]
const DARK: RGB = [58, 62, 64]
const BLACK: RGB = [28, 30, 32]
/** Bare metal, as the posts and backs of road signs are. */
const METAL: RGB = [142, 148, 150]
const RUSTY: RGB = [128, 58, 44]

/** A sign's own axes: `right` as somebody reading that side sees it. */
export type Face = (right: number, up: number, out?: number) => Vector
type At = ReturnType<typeof placed>
/** The gap between a panel and what is painted on it: closer, the two flicker into each other far out. */
const PAINT = 0.025
/** From one coat of paint to the next, for the same reason. */
const COAT = 0.012

function sides(at: At, thick: number, both: boolean): Face[] {
  const front: Face = (right, up, out = 0) => at(thick / 2 + PAINT + out, -right, up)
  const back: Face = (right, up, out = 0) => at(-thick / 2 - PAINT - out, right, up)
  return both ? [front, back] : [front]
}
export const patch = (add: Piece, on: Face, [l, r]: [number, number], [low, high]: [number, number], c: RGB, out = 0) =>
  slab(add, [on(l, low, out), on(r, low, out), on(r, high, out), on(l, high, out)], c)

/** Flat triangles, three corners each, as `trianglesOf` has them. */
export function triangles(
  add: Piece,
  on: (right: number, up: number) => Vector,
  corners: readonly Spot[],
  colour: RGB,
) {
  for (let i = 0; i < corners.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => on(...corners[i + k]))
    // A face of three corners: the other half of a slab would be nothing.
    let n = 0
    slab((...point) => n++ < 3 && add(...point), [a, b, c, c], colour)
  }
}

/** A block `wide` across its front, from `low` to `high`. */
export const block = (add: Piece, at: At, wide: number, thick: number, low: number, high: number, c: RGB) =>
  bar(add, at(0, -wide / 2, high), at(0, wide / 2, high), thick, high - low, c)

/** The same colour object each time, which is how the pen knows one again. A sign's paint is the same in the dark. */
const paints = new Map<string, RGB>()
function paintOf(fill: string): RGB {
  let paint = paints.get(fill)
  if (!paint) paints.set(fill, (paint = keptColour(rgbOf(fill))))
  return paint
}

interface Coat {
  colour: RGB
  corners: Spot[]
  out: number
  plate?: Bounds
}
/** What is painted on a design, the top coat first. */
function coatsOf(design: SignDesign, words?: readonly string[]): Coat[] {
  return layersOf(design, words)
    .map(({ item, patches, bounds, coat }) => ({
      colour: paintOf(item.fill),
      corners: trianglesOf(patches),
      out: coat * COAT,
      plate: item.plate && bounds,
    }))
    .reverse()
}
/** More than a hundred road signs share a few designs. */
const cut = new WeakMap<SignDesign, Coat[]>()
function coats(design: SignDesign, words: readonly string[]) {
  if (words.length) return coatsOf(design, words)
  let own = cut.get(design)
  if (!own) cut.set(design, (own = coatsOf(design)))
  return own
}

/** A mark as its shape needs it: which sides are painted, where its foot ends and its own words. */
export interface SignSetting {
  both: boolean
  /** What its other side has, where that is not the same. */
  back?: SignDesign
  foot: number
  words: readonly string[]
}
/** Stands a design up. */
export function drawSign(add: Piece, at: At, design: SignDesign, { both, back, foot, words }: SignSetting) {
  const { post, ahead = 0, blocks = [], frame } = design
  const hung: At = ahead ? (forward, right, up) => at(ahead + forward, right, up) : at
  const thick = post === undefined ? (design.thick ?? 0.05) : 2 * post
  const painted = coats(design, words)
  const behind = back ? coats(back, words) : painted
  const face = (on: Face, corners: readonly Spot[], colour: RGB, out: number) =>
    triangles(add, (right, up) => on(right, up, out), corners, colour)
  // The model is drawn a little see-through, and what is drawn first hides what comes later behind it. So the paint
  // comes first, from the top coat down, then the metal, then the boards and posts.
  for (const [i, on] of sides(hung, thick, both).entries())
    for (const { colour, corners, out, plate } of i ? behind : painted) {
      face(on, corners, colour, out)
      if (plate && post !== undefined) face(on, corners, METAL, -PAINT)
    }
  for (const { x = 0, w, thick: deep, low, high, ahead: forward = 0, fill } of blocks) {
    // Seen from its front, as what is painted on it.
    const own: At = (a, right, up) => hung(forward + a, right - x, up)
    block(add, own, w, deep, low ?? foot, high, paintOf(fill))
  }
  if (post !== undefined) {
    const plates = painted.flatMap(({ plate }) => plate ?? [])
    block(add, at, 0.07, 0.07, foot, Math.max(...plates.map(({ high }) => high), 1) - 0.04, METAL)
    // What holds each plate to the post.
    for (const { low, high } of plates) {
      const middle = (low + high) / 2
      bar(add, at(both ? -post : 0, 0, middle), at(post, 0, middle), 0.05, 0.05, METAL)
    }
  }
  if (frame) frameOf[frame](add, hung, foot)
}

/** What no upright block can build. */
const frameOf: Record<NonNullable<SignDesign['frame']>, (add: Piece, at: At, foot: number) => void> = {
  /** A square brick-red pillar with a plaque on its sloping top. */
  pillar(add, at) {
    const [half, low, high] = [0.15, 1.12, 1.45]
    const top = (ahead: number, right: number) => at(ahead * half, right * half, ahead > 0 ? low : high)
    const down = (ahead: number, right: number) => at(ahead * half, right * half, 0.22)
    slab(add, [down(1, -1), down(1, 1), top(1, 1), top(1, -1)], BRICK)
    slab(add, [down(-1, -1), down(-1, 1), top(-1, 1), top(-1, -1)], BRICK)
    for (const side of [-1, 1]) slab(add, [down(-1, side), down(1, side), top(1, side), top(-1, side)], BRICK)
    slab(add, [top(1, -1), top(1, 1), top(-1, 1), top(-1, -1)], paintOf('#f0f2ee'))
  },
  /** The pale disc of the garden's round sign, which shows from behind too. */
  round(add, at) {
    const disc = trianglesOf([
      {
        outline: Array.from({ length: 24 }, (_, i): Spot => {
          const turn = (i * Math.PI) / 12
          return [0.285 * Math.cos(turn), 1.705 + 0.285 * Math.sin(turn)]
        }),
      },
    ])
    for (const out of [-0.01, 0.01])
      for (let i = 0; i < disc.length; i += 3) {
        const [a, b, c] = disc.slice(i, i + 3).map(([right, up]) => at(out, right, up))
        slab(add, [a, b, c, c], PALE)
      }
  },
  /** The bar over the garden society's panel. */
  society(add, at) {
    bar(add, at(0, -1.42, 1.8), at(0, 1.42, 1.8), 0.05, 0.05, BLACK)
  },
  /** The Forestry Laboratory's: a red-brown gable under a green metal edge. */
  gabled(add, at) {
    for (const ahead of [0.125, -0.125])
      slab(add, [at(ahead, -1.2, 1.55), at(ahead, 1.2, 1.55), at(ahead, 0, 2.2), at(ahead, 0, 2.2)], RUSTY)
    for (const side of [-1, 1]) bar(add, at(0, 0, 2.28), at(0, side * 1.32, 1.565), 0.4, 0.08, DEEP)
  },
  /** The Rotary Pavilion's: a dark box that leans towards who reads it, with a plaque on its top. */
  stand(add, at) {
    const corner = (right: number, [ahead, up]: [number, number]) => at(ahead, right * 0.3, up)
    const outline: [number, number][] = [
      [-0.05, 0.12],
      [0.45, 1.05],
      [-0.1, 1.3],
      [-0.6, 0.12],
    ]
    outline.forEach((from, i) => {
      const to = outline[(i + 1) % outline.length]
      slab(add, [corner(-1, from), corner(1, from), corner(1, to), corner(-1, to)], DARK)
    })
    for (const right of [-1, 1])
      slab(
        add,
        outline.map((point) => corner(right, point)),
        DARK,
      )
    const on = (right: number, share: number) => at(0.45 - 0.55 * share, right, 1.05 + 0.25 * share + PAINT)
    slab(add, [on(-0.24, 0.1), on(0.24, 0.1), on(0.24, 0.9), on(-0.24, 0.9)], METAL)
  },
}

export type StandingSign = CampusMark & { shape: string; faces: number }
/** Whether there is enough to build one from: what it looks like and which way it looks. */
export const stands = (mark: CampusMark): mark is StandingSign =>
  mark.floor === 'outdoors' && mark.shape !== undefined && mark.faces !== undefined && !!designOf(mark.shape)

export const signThing = ({ at, shape, faces, bothSides, says }: StandingSign): StandingThing => ({
  places: [at],
  draw(start, [ground], buried) {
    const design = designOf(shape)
    if (!design) return
    const foot = buried ? -BURIED : 0
    const back = design.back === undefined ? undefined : designOf(design.back)
    drawSign(start(at, ground), placed(faces), design, {
      both: !!bothSides,
      back,
      foot,
      words: says?.split('\n') ?? [],
    })
  },
})
