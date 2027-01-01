/**
 * The signs, boards and maps outdoors as solids, each built from its own mark: moving or turning one in the editor
 * moves what stands there. Sizes come from street photos, the 2024 lidar survey and the campus splats
 * (docs/indoor-maps.md, "Signs and fences in 3D"). Words too small to read in those are plain lines, never made up.
 */
import type { CampusMark, SignShape } from './campusMarks'
import { BURIED } from './courtyard'
import { written } from './signLetters'
import { bar, CONCRETE, placed, slab, STEEL, type Piece, type RGB, type Vector } from './solids'
import type { StandingThing } from './standing'

const GREEN: RGB = [38, 118, 84]
const DEEP: RGB = [24, 74, 56]
const WHITE: RGB = [240, 242, 238]
const PALE: RGB = [196, 214, 196]
const PATH: RGB = [226, 206, 160]
const INK: RGB = [70, 80, 82]
const RED: RGB = [178, 44, 36]
const ORANGE: RGB = [206, 98, 40]
const BRICK: RGB = [190, 78, 42]
const DARK: RGB = [58, 62, 64]
const BLACK: RGB = [28, 30, 32]
const SIGNAL: RGB = [196, 30, 36]
const YELLOW: RGB = [236, 190, 40]
const BLUE: RGB = [36, 84, 160]
/** Bare metal, as the posts and backs of road signs are. */
const METAL: RGB = [142, 148, 150]
const LIME: RGB = [122, 184, 72]
const WOOD: RGB = [176, 134, 88]
const BROWN: RGB = [96, 58, 42]
const RUSTY: RGB = [128, 58, 44]
const TEAL: RGB = [38, 104, 122]
const PINE: RGB = [18, 78, 70]
const EDGE: RGB = [30, 134, 128]
const LAKE: RGB = [32, 122, 134]
const PEBBLE: RGB = [160, 150, 136]
const BRONZE: RGB = [54, 44, 38]
const GOLD: RGB = [178, 144, 92]
const ROCK: RGB = [158, 154, 152]
const ROCK_TOO: RGB = [172, 168, 164]

/** Letters on a grid three wide and five high, from the top left. */
const letters = {
  u: ['   ', '   ', '# #', '# #', '###'],
  n: ['   ', '   ', '###', '# #', '# #'],
  b: ['#  ', '#  ', '###', '# #', '###'],
  c: ['   ', '   ', '###', '#  ', '###'],
  P: ['###', '# #', '###', '#  ', '#  '],
  S: ['###', '#  ', '###', '  #', '###'],
  T: ['###', ' # ', ' # ', ' # ', ' # '],
  O: ['###', '# #', '# #', '# #', '###'],
  3: ['###', '  #', '###', '  #', '###'],
  0: ['###', '# #', '# #', '# #', '###'],
} as const
type Letter = `${keyof typeof letters}`

/** A sign's own axes: `right` as somebody reading that side sees it. */
export type Face = (right: number, up: number, out?: number) => Vector
/** The gap between a panel and what is painted on it: closer, the two flicker into each other far out. */
const PAINT = 0.025

function sides(at: ReturnType<typeof placed>, thick: number, both: boolean): Face[] {
  const front: Face = (right, up, out = 0) => at(thick / 2 + PAINT + out, -right, up)
  const back: Face = (right, up, out = 0) => at(-thick / 2 - PAINT - out, right, up)
  return both ? [front, back] : [front]
}
export const patch = (add: Piece, on: Face, [l, r]: [number, number], [low, high]: [number, number], c: RGB, out = 0) =>
  slab(add, [on(l, low, out), on(r, low, out), on(r, high, out), on(l, high, out)], c)

/** `size` is a letter's height. A run of blocks in a row is one patch. */
function write(add: Piece, on: Face, words: Letter[], left: number, top: number, size: number, colour: RGB, out = 0) {
  const cell = size / 5
  words.forEach((letter, i) => {
    const x = left + i * 4 * cell
    letters[letter].forEach((row, j) => {
      for (const { 0: run, index } of row.matchAll(/#+/g))
        patch(
          add,
          on,
          [x + index * cell, x + (index + run.length) * cell],
          [top - (j + 1) * cell, top - j * cell],
          colour,
          out,
        )
    })
  })
}

/** Words in strokes, from `left` and standing on `low`, or ending at `left`. */
function letter(
  add: Piece,
  on: Face,
  words: string,
  left: number,
  low: number,
  size: number,
  c: RGB,
  out = 0.012,
  ends = false,
) {
  const { strips, wide } = written(words, size)
  const from = ends ? left - wide : left
  for (const strip of strips)
    slab(
      add,
      strip.map(([right, up]) => on(from + right, low + up, out)),
      c,
    )
}

/** A block `wide` across its front, from `low` to `high`. */
export const block = (
  add: Piece,
  at: ReturnType<typeof placed>,
  wide: number,
  thick: number,
  low: number,
  high: number,
  c: RGB,
) => bar(add, at(0, -wide / 2, high), at(0, wide / 2, high), thick, high - low, c)

/** One post at each end, so many metres out from the middle. */
function posts(
  add: Piece,
  at: ReturnType<typeof placed>,
  out: number,
  wide: number,
  foot: number,
  top: number,
  c: RGB,
) {
  for (const side of [-out, out])
    block(add, (ahead, right, up) => at(ahead, side + right, up), wide, wide, foot, top, c)
}

/** A map in outline: grounds, the ring road and a few buildings. */
function plan(add: Piece, on: Face, [l, r]: [number, number], [low, high]: [number, number]) {
  const [w, h] = [r - l, high - low]
  const part = (a: number, b: number, c: number, d: number, colour: RGB, out: number) =>
    patch(add, on, [l + a * w, l + b * w], [low + c * h, low + d * h], colour, out)
  part(0, 1, 0, 1, WHITE, 0)
  part(0.06, 0.94, 0.08, 0.92, PALE, 0.008)
  part(0.16, 0.84, 0.16, 0.22, PATH, 0.016)
  part(0.16, 0.84, 0.76, 0.82, PATH, 0.016)
  part(0.16, 0.22, 0.22, 0.76, PATH, 0.016)
  part(0.78, 0.84, 0.22, 0.76, PATH, 0.016)
  part(0.32, 0.46, 0.34, 0.64, INK, 0.016)
  part(0.52, 0.7, 0.54, 0.66, INK, 0.016)
  part(0.54, 0.64, 0.32, 0.46, INK, 0.016)
}

/** A flat shape, its corners in order round it. No corner may turn inwards. */
function flat(add: Piece, on: Face, corners: [number, number][], colour: RGB, out = 0) {
  const [first, ...rest] = corners.map(([right, up]) => on(right, up, out))
  for (let i = 0; i < rest.length - 1; i += 2)
    slab(add, [first, rest[i], rest[i + 1], rest[i + 2] ?? rest[i + 1]], colour)
}
type Corners = [number, number][]
const box = (half: number, low: number, high: number): Corners => [
  [-half, low],
  [half, low],
  [half, high],
  [-half, high],
]
/** Eight sides, flat on top. `reach` is from the middle to a side. */
const octagon = (reach: number, middle: number): Corners =>
  Array.from({ length: 8 }, (_, i) => {
    const turn = ((i + 0.5) * Math.PI) / 4
    const far = reach / Math.cos(Math.PI / 8)
    return [far * Math.cos(turn), middle + far * Math.sin(turn)]
  })

/** A thin metal sign on a post. Its back is bare metal. */
interface Panel {
  outline: Corners
  colour: RGB
  /** Paints it. `up` is measured from the ground. */
  paint?: (add: Piece, on: Face) => void
}
/** From the middle of the post to a panel: clear of a lamp post, whose middle the sign's own post may stand in. */
const CLEAR = 0.1
function road(add: Piece, at: ReturnType<typeof placed>, foot: number, both: boolean, panels: Panel[], clear = CLEAR) {
  // The model is drawn a little see-through, and what is drawn first hides what comes later behind it. So the paint
  // comes first, from the top coat down, then the metal, then the post.
  const held: Parameters<Piece>[] = []
  const hold: Piece = (...point) => held.push(point)
  for (const on of sides(at, 2 * clear, both))
    for (const { outline, colour, paint } of panels) {
      flat(hold, on, outline, METAL, -PAINT)
      flat(hold, on, outline, colour)
      paint?.(hold, on)
    }
  for (let i = held.length - 3; i >= 0; i -= 3) for (const point of held.slice(i, i + 3)) add(...point)
  const ups = panels.map(({ outline }) => outline.map(([, up]) => up))
  block(add, at, 0.07, 0.07, foot, Math.max(...ups.flat()) - 0.04, METAL)
  // What holds each panel to the post.
  for (const own of ups) {
    const middle = (Math.min(...own) + Math.max(...own)) / 2
    bar(add, at(both ? -clear : 0, 0, middle), at(clear, 0, middle), 0.05, 0.05, METAL)
  }
}
/** Lines in place of words. */
const lines = (add: Piece, on: Face, [l, r]: [number, number], top: number, step: number, longs: number[], c: RGB) =>
  longs.forEach((long, i) =>
    patch(add, on, [l, l + long * (r - l)], [top - i * step - step * 0.45, top - i * step], c, 0.012),
  )
const stopSign: Panel = {
  outline: octagon(0.3, 2.35),
  colour: WHITE,
  paint(add, on) {
    flat(add, on, octagon(0.275, 2.35), SIGNAL, 0.012)
    write(add, on, ['S', 'T', 'O', 'P'], -0.225, 2.425, 0.15, WHITE, 0.024)
  },
}
const noParking = (middle: number): Panel => ({
  outline: box(0.16, middle - 0.16, middle + 0.16),
  colour: WHITE,
  paint(add, on) {
    flat(add, on, octagon(0.13, middle), SIGNAL, 0.012)
    flat(add, on, octagon(0.098, middle), WHITE, 0.024)
    write(add, on, ['P'], -0.036, middle + 0.06, 0.12, BLACK, 0.036)
    const [a, b] = [0.055, 0.08]
    const slash: Corners = [
      [-b, middle + a],
      [-a, middle + b],
      [b, middle - a],
      [a, middle - b],
    ]
    flat(add, on, slash, SIGNAL, 0.048)
  },
})
const wordy = (low: number): Panel => ({
  outline: box(0.23, low, low + 0.6),
  colour: WHITE,
  paint: (add, on) => lines(add, on, [-0.17, 0.17], low + 0.53, 0.1, [1, 0.8, 0.95, 0.7, 0.85], INK),
})
/** Somebody walking. */
function walker(add: Piece, on: Face, low: number) {
  const part = (...corners: Corners) =>
    flat(
      add,
      on,
      corners.map(([right, up]) => [right, low + up]),
      BLACK,
      0.012,
    )
  flat(add, on, octagon(0.045, low + 0.5), BLACK, 0.012)
  part([-0.05, 0.22], [0.05, 0.22], [0.05, 0.43], [-0.04, 0.43])
  part([-0.15, 0], [-0.1, 0], [0.02, 0.22], [-0.05, 0.22])
  part([0.1, 0], [0.15, 0], [0.05, 0.22], [-0.02, 0.22])
  part([-0.14, 0.22], [-0.1, 0.2], [-0.03, 0.4], [-0.05, 0.43])
  part([0.13, 0.22], [0.16, 0.25], [0.05, 0.43], [0.04, 0.37])
}

/** A green panel with OFFICE over an arrow to the left. */
function office(add: Piece, at: ReturnType<typeof placed>, wide: number, low: number, high: number) {
  block(add, at, wide, 0.03, low, high, METAL)
  const tall = high - low
  for (const on of sides(at, 0.03, false)) {
    patch(add, on, [-wide / 2, wide / 2], [low, high], GREEN)
    const size = tall * 0.32
    letter(add, on, 'OFFICE', -written('OFFICE', size).wide / 2, low + tall * 0.54, size, WHITE)
    const middle = low + tall * 0.27
    const [tip, neck, half] = [-0.3 * wide, -0.2 * wide, tall * 0.03]
    patch(add, on, [neck, 0.3 * wide], [middle - half, middle + half], WHITE, 0.012)
    const head: Corners = [
      [tip, middle],
      [neck, middle - 3 * half],
      [neck, middle + 3 * half],
    ]
    flat(add, on, head, WHITE, 0.012)
  }
}

type Draw = (
  add: Piece,
  at: ReturnType<typeof placed>,
  sign: { both: boolean; map: boolean; foot: number; words: string[] },
) => void
const shapes: Record<SignShape, Draw> = {
  /** The green ones along the roads, and the Library's with a map on it. */
  upright(add, at, { both, map, foot }) {
    block(add, at, 1, 0.34, foot, 0.42, CONCRETE)
    block(add, at, 0.9, 0.15, 0.42, 2.45, GREEN)
    for (const on of sides(at, 0.15, both)) {
      write(add, on, ['u', 'n', 'b', 'c'], 0.02, 2.36, 0.12, WHITE)
      if (map) {
        plan(add, on, [-0.37, 0.37], [0.75, 2.05])
        continue
      }
      ;[0.62, 0.48, 0.66, 0.4, 0.56].forEach((long, i) => {
        const top = 1.98 - i * 0.2
        patch(add, on, [-0.36, -0.36 + long], [top - 0.07, top], WHITE)
      })
    }
  },
  /** By a building or a road: a dark green panel with a bright edge and back, on a foot of pebbled concrete. */
  slim(add, at, { both, foot, words }) {
    block(add, at, 0.72, 0.2, foot, 0.4, PEBBLE)
    block(add, at, 0.7, 0.12, 0.4, 2.2, EDGE)
    for (const on of sides(at, 0.12, both)) {
      patch(add, on, [-0.34, 0.34], [0.41, 2.19], PINE)
      patch(add, on, [-0.34, 0.34], [1.85, 1.86], PALE, 0.012)
      letter(add, on, 'unbc', 0.29, 1.98, 0.12, WHITE, 0.012, true)
      if (!words.length) lines(add, on, [-0.29, 0.25], 1.54, 0.12, [0.7, 1], WHITE)
      words.forEach((line, i) => {
        const size = Math.min(0.08, 0.58 / written(line, 1).wide)
        letter(add, on, line, -0.29, 1.56 - i * 0.14, size, WHITE)
      })
    }
  },
  /** The two at the way in from University Way: stained boards under a thin metal cap, on two courses of rough rock. */
  entrance(add, at, { both, foot }) {
    const part = (wide: number, thick: number, low: number, high: number, c: RGB) =>
      block(add, at, wide, thick, low, high, c)
    part(5.3, 0.66, foot, 0.12, CONCRETE)
    // Its ends lean in a little.
    for (const [long, low, high, c] of [
      [5.3, 0.12, 0.4, ROCK],
      [5.2, 0.4, 0.67, ROCK_TOO],
    ] as const)
      part(long, 0.6, low, high, c)
    for (const side of [-1.8, 0, 1.8])
      block(add, (ahead, right, up) => at(ahead, side + right, up), 0.12, 0.12, 0.67, 0.74, DARK)
    part(5, 0.3, 0.74, 1.76, ORANGE)
    part(5.06, 0.36, 1.76, 1.8, STEEL)
    for (const on of sides(at, 0.3, both)) {
      letter(add, on, 'UNBC', -1.95, 1.08, 0.31, LAKE)
      letter(add, on, 'UNIVERSITY OF', -0.7, 1.29, 0.14, INK)
      letter(add, on, 'NORTHERN BRITISH COLUMBIA', -0.7, 1.06, 0.14, INK)
    }
  },
  /** A campus map in a black frame under a green band. */
  'map-board'(add, at, { both, foot }) {
    block(add, at, 1.3, 0.3, foot, 0.55, DARK)
    block(add, at, 1.22, 0.14, 0.55, 2.2, INK)
    for (const on of sides(at, 0.14, both)) {
      patch(add, on, [-0.55, 0.55], [1.8, 2.14], GREEN)
      write(add, on, ['u', 'n', 'b', 'c'], -0.48, 2.06, 0.18, WHITE, 0.01)
      plan(add, on, [-0.55, 0.55], [0.64, 1.74])
    }
  },
  /** The pay parking board: a heading, a green half, a map, and a small plate under it. */
  board(add, at, { both, foot }) {
    // The model is drawn a little see-through, so the post leaves out what the boards are in front of.
    for (const [low, high] of [
      [foot, 1.5],
      [1.86, 1.98],
      [2.98, 3.05],
    ])
      block(add, at, 0.11, 0.11, low, high, STEEL)
    block(add, at, 1.32, 0.18, 1.98, 2.98, INK)
    block(add, at, 0.48, 0.18, 1.5, 1.86, STEEL)
    for (const on of sides(at, 0.18, both)) {
      patch(add, on, [-0.66, 0.66], [2.78, 2.98], WHITE, 0.012)
      patch(add, on, [-0.66, 0], [1.98, 2.76], GREEN, 0.012)
      write(add, on, ['P'], -0.47, 2.64, 0.5, WHITE, 0.024)
      patch(add, on, [0.02, 0.66], [1.98, 2.76], WHITE, 0.012)
      patch(add, on, [0.1, 0.58], [2.08, 2.66], PALE, 0.024)
      patch(add, on, [-0.24, 0.24], [1.5, 1.86], WHITE)
    }
  },
  /** An ordinary parking or road sign on its own post. */
  small(add, at, sign) {
    block(add, at, 0.07, 0.07, sign.foot, 1.6, STEEL)
    block(add, at, 0.07, 0.07, 2.2, 2.3, STEEL)
    block(add, at, 0.32, 0.12, 1.6, 2.2, STEEL)
    notice(add, at, 0.12, sign.both)
  },
  /** The same sign on a post that is there already, a lamp's say. */
  'on-post'(add, at, { both }) {
    notice(add, at, 0.16, both)
  },
  /** The wide white plate on a gate or a fence. */
  plate(add, at, { both }) {
    for (const on of sides(at, 0.05, both)) {
      patch(add, on, [-0.5, 0.5], [1.15, 1.5], WHITE)
      patch(add, on, [-0.4, 0.4], [1.28, 1.38], RED, 0.012)
    }
  },
  /** Its place is on the wall. */
  'wall-map'(add, at) {
    block(add, at, 1, 0.06, 1.15, 2.35, METAL)
    for (const on of sides(at, 0.06, false)) plan(add, on, [-0.44, 0.44], [1.21, 2.29])
  },
  /** Pay parking: a green band over a white board with a green half. Its small print is plain lines. */
  'wall-board'(add, at) {
    block(add, at, 0.98, 0.04, 1, 1.72, METAL)
    block(add, at, 0.84, 0.04, 1.78, 2.02, METAL)
    for (const on of sides(at, 0.04, false)) {
      patch(add, on, [-0.42, 0.42], [1.78, 2.02], PINE)
      letter(add, on, 'Pay Station', -written('Pay Station', 0.1).wide / 2, 1.85, 0.1, WHITE)
      patch(add, on, [-0.49, 0.49], [1, 1.72], WHITE)
      letter(add, on, 'PAY PARKING', -0.27, 1.5, 0.08, INK)
      patch(add, on, [-0.49, 0], [1, 1.42], PINE, 0.012)
      lines(add, on, [-0.43, -0.06], 1.34, 0.1, [0.9, 1, 0.7], WHITE)
    }
  },
  /** Raised letters on dark bronze, too small to read in 3D. */
  'wall-plaque'(add, at) {
    block(add, at, 0.6, 0.05, 1.43, 1.78, BRONZE)
    for (const on of sides(at, 0.05, false)) {
      lines(add, on, [-0.23, 0.23], 1.735, 0.055, [1], GOLD)
      lines(add, on, [-0.17, 0.17], 1.67, 0.042, [1, 1], GOLD)
      lines(add, on, [-0.23, 0.23], 1.55, 0.042, [1, 1], GOLD)
    }
  },
  /** From the edge of a canopy's ceiling, and on a wall beside it. */
  'office-hung': (add, at) => office(add, at, 0.54, 2.27, 2.57),
  'office-wall': (add, at) => office(add, at, 0.84, 2.09, 2.41),
  /** The campus rules, tied to a deck's railing. Its place is on the deck, half a metre behind the railing. */
  'rail-board'(add, at) {
    const board: typeof at = (ahead, right, up) => at(0.5 + ahead, right, up)
    block(add, board, 1.35, 0.03, 0.34, 0.95, DEEP)
    for (const on of sides(board, 0.03, false)) {
      patch(add, on, [-0.67, 0.67], [0.35, 0.94], GREEN)
      lines(add, on, [-0.55, 0.55], 0.76, 0.1, [0.95, 0.5, 0.9, 0.7], WHITE)
      write(add, on, ['u', 'n', 'b', 'c'], -0.11, 0.91, 0.08, WHITE, 0.012)
    }
  },
  /** A square brick-red pillar with a plaque on its sloping top. */
  pillar(add, at, { foot }) {
    block(add, at, 0.42, 0.42, foot, 0.22, CONCRETE)
    const [half, low, high] = [0.15, 1.12, 1.45]
    const top = (ahead: number, right: number) => at(ahead * half, right * half, ahead > 0 ? low : high)
    const down = (ahead: number, right: number) => at(ahead * half, right * half, 0.22)
    slab(add, [down(1, -1), down(1, 1), top(1, 1), top(1, -1)], BRICK)
    slab(add, [down(-1, -1), down(-1, 1), top(-1, 1), top(-1, -1)], BRICK)
    for (const side of [-1, 1]) slab(add, [down(-1, side), down(1, side), top(1, side), top(-1, side)], BRICK)
    slab(add, [top(1, -1), top(1, 1), top(-1, 1), top(-1, -1)], WHITE)
  },
  stop: (add, at, { both, foot }) => road(add, at, foot, both, [stopSign]),
  'stop-plate': (add, at, { both, foot }) =>
    road(add, at, foot, both, [stopSign, { outline: box(0.2, 1.82, 2), colour: WHITE }]),
  yield: (add, at, { both, foot }) =>
    road(add, at, foot, both, [
      {
        outline: [
          [0, 1.98],
          [0.4, 2.67],
          [-0.4, 2.67],
        ],
        colour: SIGNAL,
        paint(add, on) {
          const middle: Corners = [
            [0, 2.2],
            [0.21, 2.56],
            [-0.21, 2.56],
          ]
          flat(add, on, middle, WHITE, 0.012)
        },
      },
    ]),
  crossing: (add, at, { both, foot }) =>
    road(add, at, foot, both, [
      { outline: box(0.3, 2, 2.75), colour: WHITE, paint: (add, on) => walker(add, on, 2.1) },
    ]),
  /** Under a crossing sign on its post. */
  charging: (add, at, { both, foot }) =>
    road(add, at, foot, both, [
      {
        outline: box(0.16, 1.46, 1.98),
        colour: BLUE,
        paint(add, on) {
          // A pump with its plug, over three lines of small words.
          patch(add, on, [-0.08, 0.03], [1.7, 1.92], WHITE, 0.012)
          patch(add, on, [-0.06, 0.01], [1.83, 1.89], BLUE, 0.024)
          patch(add, on, [-0.1, 0.05], [1.68, 1.7], WHITE, 0.012)
          patch(add, on, [0.03, 0.08], [1.73, 1.75], WHITE, 0.012)
          patch(add, on, [0.07, 0.09], [1.73, 1.86], WHITE, 0.012)
          patch(add, on, [0.055, 0.105], [1.86, 1.9], WHITE, 0.012)
          for (const [half, top] of [
            [0.11, 1.65],
            [0.1, 1.59],
            [0.09, 1.53],
          ])
            patch(add, on, [-half, half], [top - 0.035, top], WHITE, 0.012)
        },
      },
      {
        outline: box(0.16, 1.26, 1.45),
        colour: WHITE,
        paint(add, on) {
          patch(add, on, [-0.11, 0.04], [1.335, 1.375], BLUE, 0.012)
          const head: Corners = [
            [0.04, 1.295],
            [0.11, 1.355],
            [0.04, 1.415],
          ]
          flat(add, on, head, BLUE, 0.012)
        },
      },
    ]),
  speed: (add, at, { both, foot }) =>
    road(add, at, foot, both, [
      {
        outline: box(0.3, 2, 2.75),
        colour: WHITE,
        paint(add, on) {
          patch(add, on, [-0.22, 0.22], [2.6, 2.67], BLACK, 0.012)
          write(add, on, ['3', '0'], -0.21, 2.5, 0.3, BLACK, 0.012)
          patch(add, on, [-0.1, 0.1], [2.08, 2.13], BLACK, 0.012)
        },
      },
    ]),
  'speed-board': (add, at, { both, foot }) =>
    road(add, at, foot, both, [
      {
        outline: box(0.38, 2.2, 3.3),
        colour: YELLOW,
        paint(add, on) {
          patch(add, on, [-0.28, 0.28], [2.98, 3.06], BLACK, 0.012)
          patch(add, on, [-0.28, 0.28], [3.12, 3.2], BLACK, 0.012)
          patch(add, on, [-0.31, 0.31], [2.28, 2.88], BLACK, 0.012)
        },
      },
    ]),
  arrow: (add, at, { both, foot }) =>
    road(add, at, foot, both, [
      {
        outline: box(0.23, 1.9, 2.65),
        colour: WHITE,
        paint(add, on) {
          const head: Corners = [
            [0.15, 1.98],
            [0.15, 2.18],
            [-0.05, 1.98],
          ]
          patch(add, on, [-0.12, -0.05], [2.3, 2.56], BLACK, 0.012)
          const turn: Corners = [
            [-0.12, 2.3],
            [0.02, 2.05],
            [0.08, 2.11],
            [-0.05, 2.3],
          ]
          flat(add, on, turn, BLACK, 0.012)
          flat(add, on, head, BLACK, 0.012)
        },
      },
    ]),
  'no-parking': (add, at, { both, foot }) => road(add, at, foot, both, [noParking(1.8)]),
  'no-parking-words': (add, at, { both, foot }) => road(add, at, foot, both, [noParking(2.14), wordy(1.36)]),
  reserved: (add, at, { both, foot }) =>
    road(add, at, foot, both, [
      {
        outline: box(0.23, 1.9, 2.65),
        colour: SIGNAL,
        paint(add, on) {
          lines(add, on, [-0.17, 0.17], 2.57, 0.11, [1, 0.8, 0.9], WHITE)
          write(add, on, ['P'], -0.075, 2.2, 0.24, WHITE, 0.012)
        },
      },
    ]),
  accessible: (add, at, { both, foot }) =>
    road(add, at, foot, both, [
      {
        outline: box(0.23, 1.8, 2.4),
        colour: WHITE,
        paint(add, on) {
          patch(add, on, [-0.17, 0.17], [2, 2.34], BLUE, 0.012)
          // A seat, its back and its wheel.
          flat(add, on, octagon(0.03, 2.29), WHITE, 0.024)
          patch(add, on, [-0.02, 0.02], [2.14, 2.25], WHITE, 0.024)
          patch(add, on, [-0.02, 0.09], [2.14, 2.17], WHITE, 0.024)
          patch(add, on, [0.06, 0.09], [2.04, 2.14], WHITE, 0.024)
          patch(add, on, [-0.09, 0.04], [2.04, 2.07], WHITE, 0.024)
          patch(add, on, [-0.09, -0.06], [2.04, 2.17], WHITE, 0.024)
          patch(add, on, [-0.12, 0.12], [1.86, 1.92], GREEN, 0.012)
        },
      },
    ]),
  words: (add, at, { both, foot }) => road(add, at, foot, both, [wordy(1.6)]),
  symbol: (add, at, { both, foot }) =>
    road(add, at, foot, both, [
      {
        outline: box(0.15, 1.65, 1.95),
        colour: WHITE,
        paint(add, on) {
          flat(add, on, octagon(0.055, 1.84), BLACK, 0.012)
          patch(add, on, [-0.1, 0.1], [1.7, 1.74], BLACK, 0.012)
        },
      },
    ]),
  /** Its small words are plain lines. */
  idling: (add, at, { both, foot }) =>
    road(add, at, foot, both, [
      {
        outline: box(0.2, 1.55, 2.15),
        colour: YELLOW,
        paint(add, on) {
          patch(add, on, [-0.2, 0.2], [1.55, 1.67], BLUE, 0.012)
          patch(add, on, [-0.14, 0.14], [1.59, 1.63], WHITE, 0.024)
          patch(add, on, [-0.15, 0.15], [2.06, 2.11], INK, 0.012)
          flat(add, on, octagon(0.14, 1.86), SIGNAL, 0.012)
          flat(add, on, octagon(0.108, 1.86), YELLOW, 0.024)
          patch(add, on, [-0.07, 0.07], [1.82, 1.89], INK, 0.036)
          const [a, b] = [0.06, 0.085]
          const slash: Corners = [
            [-b, 1.86 + a],
            [-a, 1.86 + b],
            [b, 1.86 - a],
            [a, 1.86 - b],
          ]
          flat(add, on, slash, SIGNAL, 0.048)
        },
      },
    ]),
  /** Further out than the others: a parking lot's posts are thick. */
  'lot-plate': (add, at, { both, foot }) =>
    road(
      add,
      at,
      foot,
      both,
      [
        {
          outline: box(0.25, 2.9, 3.6),
          colour: WHITE,
          paint(add, on) {
            patch(add, on, [-0.25, 0.25], [3.08, 3.38], LIME, 0.012)
            patch(add, on, [-0.17, 0.17], [2.97, 3.03], INK, 0.012)
            patch(add, on, [-0.17, 0.17], [3.45, 3.52], INK, 0.012)
          },
        },
      ],
      0.18,
    ),
  ways: (add, at, { both, foot }) =>
    road(add, at, foot, both, [
      {
        outline: box(0.55, 2.2, 3),
        colour: WHITE,
        paint(add, on) {
          patch(add, on, [-0.4, 0.4], [2.83, 2.92], GREEN, 0.012)
          patch(add, on, [-0.55, -0.02], [2.2, 2.74], DEEP, 0.012)
          for (const top of [2.64, 2.5, 2.36]) patch(add, on, [-0.48, -0.12], [top - 0.05, top], WHITE, 0.024)
          for (const top of [2.64, 2.5, 2.36]) patch(add, on, [0.06, 0.45], [top - 0.05, top], INK, 0.012)
        },
      },
    ]),
  directions(add, at, { both, foot }) {
    for (const side of [-0.5, 0.5]) {
      const post: typeof at = (ahead, right, up) => at(ahead, side + right, up)
      block(add, post, 0.09, 0.09, foot, 1.4, METAL)
    }
    block(add, at, 1.4, 0.06, 1.4, 2.15, DEEP)
    for (const on of sides(at, 0.06, both)) {
      patch(add, on, [-0.7, 0.7], [1.4, 2.15], GREEN)
      lines(add, on, [-0.55, 0.55], 2.05, 0.15, [0.5, 1, 0.8, 0.9], WHITE)
    }
  },
  'street-name': (add, at, { both, foot }) =>
    road(add, at, foot, both, [
      {
        outline: box(0.5, 2.7, 2.92),
        colour: GREEN,
        paint: (add, on) => patch(add, on, [-0.4, 0.4], [2.77, 2.85], WHITE, 0.012),
      },
    ]),
  /** The new garden's: its round emblem on the left, a heading and small print on the right. */
  welcome(add, at, { both, foot }) {
    posts(add, at, 0.5, 0.09, foot, 1, WOOD)
    block(add, at, 1.35, 0.05, 1, 1.97, WHITE)
    for (const on of sides(at, 0.05, both)) {
      const emblem = (reach: number, colour: RGB, out: number) =>
        flat(add, on, octagon(reach, 1.5).map(([right, up]) => [right - 0.3, up]) as Corners, colour, out)
      emblem(0.3, INK, 0)
      emblem(0.285, WHITE, 0.008)
      emblem(0.11, GREEN, 0.016)
      lines(add, on, [0.1, 0.58], 1.66, 0.12, [1], INK)
      lines(add, on, [0.1, 0.58], 1.48, 0.07, [0.9, 1, 0.8, 0.95], INK)
    }
  },
  /** The older garden's, by a bed: a pale disc in a dark green frame on one post. */
  round(add, at, { both, foot }) {
    block(add, at, 0.07, 0.07, foot, 1.38, DEEP)
    for (const side of [-0.305, 0.305]) {
      const edge: typeof at = (ahead, right, up) => at(ahead, side + right, up)
      block(add, edge, 0.04, 0.04, 1.38, 2.03, DEEP)
    }
    for (const low of [1.38, 1.99]) block(add, at, 0.57, 0.04, low, low + 0.04, DEEP)
    for (const on of [...sides(at, 0, true)]) flat(add, on, octagon(0.28, 1.705), PALE, -0.015)
    for (const on of sides(at, 0, both)) {
      flat(add, on, octagon(0.225, 1.705), DEEP, -0.005)
      flat(add, on, octagon(0.215, 1.705), PALE, 0.003)
      for (const [half, top] of [
        [0.12, 1.79],
        [0.13, 1.7],
      ])
        patch(add, on, [-half, half], [top - 0.05, top], INK, 0.011)
    }
  },
  /** The garden society's, on two posts of its yard's fence. */
  society(add, at, { both, foot }) {
    posts(add, at, 1.42, 0.07, foot, 1.85, BLACK)
    bar(add, at(0, -1.42, 1.8), at(0, 1.42, 1.8), 0.05, 0.05, BLACK)
    block(add, at, 2.4, 0.03, 0.55, 1.75, PALE)
    for (const on of sides(at, 0.03, both)) {
      const tree: Corners = [
        [-1.05, 0.75],
        [-0.72, 0.75],
        [-0.885, 1.7],
      ]
      flat(add, on, tree, BLACK, 0)
      flat(add, on, octagon(0.2, 0.9).map(([right, up]) => [right - 0.7, up]) as Corners, WHITE, 0.012)
      for (const [half, top, tall] of [
        [0.63, 1.64, 0.11],
        [0.76, 1.46, 0.11],
        [0.32, 1.28, 0.11],
        [0.68, 0.97, 0.06],
        [0.72, 0.8, 0.06],
        [0.48, 0.67, 0.05],
      ])
        patch(add, on, [0.36 - half, 0.36 + half], [top - tall, top], BLACK, 0)
    }
  },
  /** Beside it: a heading over two rows of white sheets. */
  donors(add, at, { both, foot }) {
    posts(add, at, 1.2, 0.18, foot, 2.25, BROWN)
    block(add, at, 2.25, 0.08, 0.95, 2.1, BROWN)
    for (const on of sides(at, 0.08, both)) {
      for (const [half, top] of [
        [0.45, 2.02],
        [0.6, 1.88],
      ])
        patch(add, on, [-half, half], [top - 0.08, top], WHITE)
      for (let i = 0; i < 6; i++)
        for (const low of [1.05, 1.4]) patch(add, on, [-1 + i * 0.34, -0.72 + i * 0.34], [low, low + 0.3], WHITE)
    }
  },
  /** The Forestry Laboratory's: a red-brown gable under a green metal edge, with a blue-green panel. */
  gabled(add, at, { both, foot }) {
    block(add, at, 2.4, 0.3, foot, 0.35, CONCRETE)
    block(add, at, 2.4, 0.3, 0.35, 1.55, RUSTY)
    for (const on of sides(at, 0.3 - 2 * PAINT, true)) {
      const gable: Corners = [
        [-1.2, 1.55],
        [1.2, 1.55],
        [0, 2.2],
      ]
      flat(add, on, gable, RUSTY)
    }
    for (const side of [-1, 1]) bar(add, at(0, 0, 2.28), at(0, side * 1.32, 1.565), 0.4, 0.08, DEEP)
    for (const on of sides(at, 0.3, both)) {
      patch(add, on, [-0.45, 0.45], [1.6, 1.72], WHITE)
      patch(add, on, [-0.98, 0.98], [0.6, 1.4], TEAL)
      lines(add, on, [-0.8, 0.8], 1.25, 0.28, [1, 0.6], WHITE)
    }
  },
  /** The Rotary Pavilion's: a dark box that leans towards who reads it, with a plaque on its top. Its words cannot be read in the photos. */
  stand(add, at, { foot }) {
    block(add, at, 0.75, 0.7, foot, 0.12, CONCRETE)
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
function notice(add: Piece, at: ReturnType<typeof placed>, thick: number, both: boolean) {
  for (const on of sides(at, thick, both)) {
    patch(add, on, [-0.16, 0.16], [1.6, 2.2], WHITE)
    write(add, on, ['P'], -0.06, 2.12, 0.22, RED, 0.012)
    patch(add, on, [-0.1, 0.1], [1.7, 1.75], INK, 0.012)
  }
}

export type StandingSign = CampusMark & { shape: SignShape; faces: number }
/** Whether there is enough to build one from: what it looks like and which way it looks. */
export const stands = (mark: CampusMark): mark is StandingSign =>
  mark.floor === 'outdoors' && mark.shape !== undefined && mark.faces !== undefined

export const signThing = ({ kind, at, shape, faces, bothSides, says }: StandingSign): StandingThing => ({
  places: [at],
  draw(start, [ground], buried) {
    const foot = buried ? -BURIED : 0
    const words = says?.split('\n') ?? []
    shapes[shape](start(at, ground), placed(faces), { both: !!bothSides, map: kind === 'directory', foot, words })
  },
})
