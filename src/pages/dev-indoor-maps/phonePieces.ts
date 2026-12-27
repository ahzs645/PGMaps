/**
 * The Help Line phones outdoors as solids: an open yellow hood on a post, with the words round its roof. Each is built
 * from its own mark, so moving or turning one in the editor changes what stands there. Like the fire hydrants they
 * always show, also while their symbols are off the map. Sizes are fitted from photos (docs/indoor-maps.md, "Help Line
 * phones").
 */
import type { CampusMark, PhonePaint } from './campusMarks'
import { BURIED } from './courtyard'
import { written } from './signLetters'
import { block, patch, type Face } from './signPieces'
import { bar, GLOBE, keptColour, placed, slab, turned, type Piece, type RGB, type Vector, type XY } from './solids'
import type { StandingThing } from './standing'

/** Metres to the top of the roof, and of one that has lost the band round it. */
export const PHONE_HEIGHT = 2.14
export const BARE_HEIGHT = 1.97
/** Metres across its front and from front to back. */
export const PHONE_SIZE = [0.67, 0.68] as const
/** The mark is at the middle of the post, which is this far behind the middle of the hood. */
export const POST_BACK = 0.29

const YELLOW = keptColour([232, 184, 66])
const OLIVE = keptColour([134, 136, 104])
/** The band's own lit panel, the call box and the sticker. */
const PANEL = keptColour([246, 190, 40])
const SHEET = keptColour([226, 206, 130])
const STEEL = keptColour([150, 147, 143])
const PLATE = keptColour([172, 170, 166])
const TRIM = keptColour([186, 188, 180])
const GREY_BOX = keptColour([122, 122, 124])
const ROOF = keptColour([120, 123, 114])
const CEILING = keptColour([214, 206, 186])
const INK = keptColour([12, 14, 16])
const WORN = keptColour([52, 58, 52])
const BUTTON = keptColour([150, 62, 56])
const GLASS = keptColour([222, 224, 222])

/** The walls, from their foot to their top, and the band over them. */
const [LOW, HIGH] = [0.81, 1.93]
const BAND = 1.98
/** Half of the hood across, over its walls, and half of it from front to back. */
const HALF = 0.3325
const DEEP = PHONE_SIZE[1] / 2
const THICK = 0.03
/** Along a side wall, from the middle of the hood to its front: the back panel, the glass and the front panel. */
const GLASS_FROM = -0.135
const GLASS_TO = 0.125
const POST = [0.197, 0.107] as const
const SHOE = 0.115
/** Between a surface and what is painted on it. */
const PAINT = 0.02

const isOlive = (paint: PhonePaint) => paint === 'olive'

export const isPhone = (mark: CampusMark) => mark.kind === 'emergency-phone' && mark.floor === 'outdoors'

type Place = ReturnType<typeof placed>
/** One of its four sides as somebody in front of that side reads it: 0 the front, 1 to 3 on round to the left. */
const sideOf =
  (hood: Place, turn: number): Face =>
  (right, up, out = 0) => {
    const far = (turn % 2 ? HALF : DEEP) + out
    return [
      () => hood(far, -right, up),
      () => hood(right, far, up),
      () => hood(-far, right, up),
      () => hood(-right, -far, up),
    ][turn]()
  }

/** Words in strokes, `wide` metres of them round the middle. */
function words(add: Piece, on: (right: number, up: number) => Vector, text: string, size: number, wide: number) {
  const drawn = written(text, size, size * 0.2)
  const stretch = wide / drawn.wide
  for (const strip of drawn.strips)
    slab(
      add,
      strip.map(([right, up]) => on((right - drawn.wide / 2) * stretch, up)),
      INK,
    )
}

/** The post on its foot. Both looks have it. */
function stand(add: Piece, at: Place, colour: RGB, buried: number) {
  block(add, at, 0.37, 0.37, -buried, 0.02, colour)
  // The shoe slopes in to the post.
  const [wide, deep] = POST
  const corner = (k: number, up: number): Vector => {
    const out = up < SHOE ? 0.055 : 0
    const [ahead, right] = [k === 1 || k === 2 ? 1 : -1, k > 1 ? 1 : -1]
    return at(ahead * (deep / 2 + out), right * (wide / 2 + out), up)
  }
  for (let k = 0; k < 4; k++) {
    const next = (k + 1) % 4
    slab(add, [corner(next, 0.02), corner(k, 0.02), corner(k, SHOE), corner(next, SHOE)], colour)
  }
  block(add, at, wide, deep, SHOE, LOW + 0.03, colour)
}

function simple(add: Piece, hood: Place, colour: RGB, bare: boolean) {
  for (const side of [-1, 1])
    block(
      add,
      (ahead, right, up) => hood(ahead, side * (HALF - THICK / 2) + right, up),
      THICK,
      2 * DEEP,
      LOW,
      HIGH,
      colour,
    )
  block(add, (ahead, right, up) => hood(ahead - DEEP + THICK / 2, right, up), 2 * HALF, THICK, LOW, HIGH, colour)
  roof(add, hood, bare, colour, SHEET)
}

function roof(add: Piece, hood: Place, bare: boolean, frame: RGB, under: RGB) {
  const top = bare ? BARE_HEIGHT : BAND
  // A strip of metal between the walls and the band, or the plain roof of one without it.
  block(add, hood, 2 * HALF - 0.01, 2 * DEEP - 0.01, HIGH, top, bare ? ROOF : TRIM)
  if (!bare) block(add, hood, PHONE_SIZE[0], PHONE_SIZE[1], BAND, PHONE_HEIGHT, frame)
  const [r, a] = [HALF - THICK, DEEP - THICK]
  slab(add, [hood(-a, -r, HIGH), hood(-a, r, HIGH), hood(a, r, HIGH), hood(a, -r, HIGH)], under)
}

/** A sheet that is painted outside and bare metal inside, between two places along one side of the hood. */
function sheet(add: Piece, on: Face, along: [number, number], colour: RGB) {
  patch(add, on, along, [LOW, HIGH], colour)
  patch(add, on, along, [LOW, HIGH], STEEL, -THICK)
}

/** Where paint is off, as seen in photos: along a side from the back, how wide, and from where to where up. */
type Patch = readonly [side: 1 | 3, from: number, to: number, low: number, high: number]
const worn: Partial<Record<PhonePaint, readonly Patch[]>> = {
  // Its right side is nearly all bare. The other has streaks.
  olive: [
    [3, -0.32, -0.15, 0.84, 1.86],
    [3, 0.15, 0.31, 0.84, 1.72],
    [1, 0.27, 0.31, 0.84, 1.2],
    [1, 0.21, 0.225, 0.9, 1.55],
    [1, -0.165, -0.145, 0.84, 1.15],
  ],
  bare: [
    [1, -0.24, -0.15, 0.96, 1.85],
    [1, 0.15, 0.2, 0.84, 1.86],
  ],
}

function real(add: Piece, at: Place, hood: Place, paint: PhonePaint, booth: number | undefined) {
  const colour = isOlive(paint) ? OLIVE : YELLOW
  const bare = paint === 'bare'
  const [front, left, back, right] = [0, 1, 2, 3].map((turn) => sideOf(hood, turn))
  // The model is a little see-through, and what is drawn first hides what comes later: the paint before what it is on.
  if (!bare)
    for (const on of [front, left, back, right]) {
      words(add, (r, up) => on(r, 2.021 + up, 0.024), 'HELP LINE', 0.068, 0.58)
      patch(add, on, [-0.3135, 0.3135], [2, 2.11], PANEL, 0.012)
    }
  for (const [side, from, to, low, high] of worn[paint] ?? []) {
    // The left side reads from the back to the front, the right side from the front.
    const [a, b] = side === 1 ? [from, to] : [-to, -from]
    patch(add, side === 1 ? left : right, [a, b], [low, high], WORN, 0.012)
  }

  // Inside: a call box on a plate of smooth metal down the middle of the back.
  const inner: Face = (r, up, out = 0) => hood(-DEEP + THICK + out, -r, up)
  if (booth !== undefined) {
    words(add, (r, up) => inner(r, 1.84 + up, 0.035), String(booth), 0.05, 0.03 * String(booth).length)
    patch(add, inner, [-0.035, 0.035], [1.83, 1.9], PANEL, 0.028)
  }
  const box = [0.1, 1.12, 1.355] as const
  /** Its front, from the back wall. */
  const reach = 0.167
  const button: Piece = (x, y, out, tint, light) => add(...inner(0.05 + x, 1.305 + y, reach + out), tint, light)
  turned(
    button,
    [
      [0.025, 0.002],
      [0.025, 0.014],
      [0, 0.016],
    ],
    BUTTON,
    10,
  )
  turned(
    button,
    [
      [0.036, 0],
      [0.036, 0.008],
      [0.025, 0.008],
    ],
    GLASS,
    10,
  )
  for (let i = 0; i < 5; i++)
    patch(add, inner, [-0.07, 0.07], [1.142 + i * 0.012, 1.148 + i * 0.012], INK, reach + 0.004)
  for (const x of [-0.085, 0.085])
    for (const y of [1.135, 1.34])
      patch(add, inner, [x - 0.005, x + 0.005], [y - 0.005, y + 0.005], STEEL, reach + 0.004)
  for (const side of [-1, 1]) {
    // The word reads downward: its left end is at the top.
    const on = (along: number, over: number, out: number) => inner(side * (box[0] + out), 1.238 - along, 0.09 + over)
    const text = written('EMERGENCY', 0.022, 0.004)
    const stretch = 0.17 / text.wide
    for (const strip of text.strips)
      slab(
        add,
        strip.map(([r, up]) => on((r - text.wide / 2) * stretch, side * (0.011 - up), 0.008)),
        PANEL,
      )
    slab(add, [on(-0.1, -0.02, 0.004), on(0.1, -0.02, 0.004), on(0.1, 0.02, 0.004), on(-0.1, 0.02, 0.004)], INK)
  }
  bar(add, inner(-box[0], box[2], reach / 2), inner(box[0], box[2], reach / 2), reach, box[2] - box[1], PANEL)
  patch(add, inner, [-0.12, 0.12], [LOW, HIGH], PLATE, PAINT)

  // The walls, with a pane between two metal posts in each side. Clear glass is drawn as its frame.
  sheet(add, back, [-HALF, HALF], colour)
  for (const [on, forward] of [
    [left, 1],
    [right, -1],
  ] as const) {
    const along = (a: number, b: number): [number, number] => (forward > 0 ? [a, b] : [-b, -a])
    sheet(add, on, along(-DEEP, GLASS_FROM), colour)
    sheet(add, on, along(GLASS_TO, DEEP), colour)
    const rod = (a: number, wide: number, low: number, high: number) =>
      bar(
        add,
        on(forward * (a - wide / 2), high, -THICK / 2),
        on(forward * (a + wide / 2), high, -THICK / 2),
        THICK + 0.006,
        high - low,
        TRIM,
      )
    rod(DEEP - 0.009, 0.02, LOW, HIGH)
    rod(GLASS_TO, 0.02, LOW, HIGH)
    rod(GLASS_FROM, 0.02, LOW, HIGH)
    for (const low of [LOW, HIGH - 0.02]) rod((GLASS_FROM + GLASS_TO) / 2, GLASS_TO - GLASS_FROM, low, low + 0.02)
    // Closes the foot of the sheets.
    for (const [a, b] of [
      [-DEEP, GLASS_FROM],
      [GLASS_TO, DEEP],
    ])
      rod((a + b) / 2, b - a, LOW, LOW + 0.012)
  }
  bar(add, back(-HALF, LOW + 0.012, -THICK / 2), back(HALF, LOW + 0.012, -THICK / 2), THICK, 0.012, TRIM)
  // Two rods across the open foot, before the back.
  for (const out of [0.09, 0.2])
    bar(add, inner(-HALF + 0.02, 0.86, out), inner(HALF - 0.02, 0.86, out), 0.015, 0.015, PLATE)

  if (!bare) {
    // A lamp under the roof, and a grey box on the back.
    bar(add, hood(0, -0.15, HIGH - 0.002), hood(0, 0.15, HIGH - 0.002), 0.1, 0.03, GLOBE)
    bar(add, back(-0.125, 1.85, 0.06), back(0.125, 1.85, 0.06), 0.12, 0.35, GREY_BOX)
  }
  roof(add, hood, bare, colour, CEILING)
  for (const x of [-1, 1])
    for (const y of [-1, 1]) {
      const bolt: Piece = (e, n, up, tint, light) => add(...at(x * 0.155 + n, y * 0.155 + e, up), tint, light)
      turned(
        bolt,
        [
          [0.014, 0.02],
          [0.014, 0.036],
          [0, 0.036],
        ],
        GREY_BOX,
        6,
      )
    }
}

export const phoneThing = (
  { at: spot, faces = 0, paint, booth }: CampusMark,
  look: 'simple' | 'real' = 'simple',
): StandingThing => ({
  places: [spot],
  draw(start, [ground], buried) {
    const add = start(spot, ground)
    const at = placed(faces)
    const hood: Place = (ahead, right, up) => at(POST_BACK + ahead, right, up)
    const own = (paint ?? 'yellow') as PhonePaint
    const colour = isOlive(own) ? OLIVE : YELLOW
    if (look === 'real') real(add, at, hood, own, booth)
    else simple(add, hood, colour, own === 'bare')
    stand(add, at, colour, buried ? BURIED : 0)
  },
})

const METRE_LAT = 111_300
/** Where the lamp under its roof shines from, as `lampGlasses` has the street lights. One without its band has none. */
export function phoneGlass({ at: post, faces = 0, paint }: CampusMark): { post: XY; at: XY; up: number }[] {
  if (paint === 'bare') return []
  const [east, north] = placed(faces)(POST_BACK, 0, 0)
  const at: XY = [post[0] + east / (METRE_LAT * Math.cos((post[1] * Math.PI) / 180)), post[1] + north / METRE_LAT]
  return [{ post, at, up: HIGH - 0.05 }]
}
