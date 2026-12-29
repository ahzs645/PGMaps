/**
 * The benches and picnic tables that stay outdoors, as plain solids. `outdoor-seats.json` has the places and
 * `docs/indoor-maps.md` ("Street lights, stairs, ramps and shelters") says how they were found. Sizes are per kind.
 * The curved benches of the fire circle are in `courtyard.ts`.
 */
import rows from './outdoor-seats.json'
import { bar, CONCRETE, placed, turned, type Piece, type RGB, type Start, type XY } from './solids'

/** Metres along and across, and to the top. */
export const seatKinds = {
  /** A bench whose back carries advertising. */
  advert: { length: 2, width: 0.75, height: 1.05 },
  /** A long bench of dark slats on thin legs. */
  slatted: { length: 2.6, width: 0.75, height: 0.9 },
  /** A wooden bench with a back, as in the older botanical garden. */
  wooden: { length: 1.8, width: 0.65, height: 0.88 },
  /** A concrete table with a bench on each long side. */
  picnic: { length: 1.8, width: 1.64, height: 0.76 },
  /** A round metal table on one post with four seats fixed to it, each with a back. */
  round: { length: 2.3, width: 2.3, height: 0.86 },
} as const

/**
 * `toward` is the compass bearing of the long side, or of one seat of a round table. People on a bench face its left.
 * `deck` is the height in metres above the sea of a part of a building that a piece stands on. `since` is the
 * year the shelter or lot it belongs to opened, where the ground beside it is older. `from` is what showed it.
 */
export type Seat = {
  id: string
  kind: keyof typeof seatKinds
  at: XY
  toward: number
  deck?: number
  since?: number
  from: ('street' | 'campus' | 'aerial')[]
}
export const seats = rows as Seat[]

const CAST: RGB = [190, 187, 174]
const METAL: RGB = [52, 64, 60]
const CHAR: RGB = [50, 42, 38]
const WOOD: RGB = [128, 92, 72]
const POSTER: RGB = [70, 92, 140]
/** Metres up to a seat. */
const SEAT = 0.45

function advert(add: Piece, toward: number, buried: number) {
  const at = placed(toward)
  const { length, width, height } = seatKinds.advert
  const [far, back] = [length / 2, width / 2]
  bar(add, at(-far, -0.12, SEAT), at(far, -0.12, SEAT), 0.5, 0.08, CONCRETE)
  bar(add, at(-far, back - 0.1, height), at(far, back - 0.1, height), 0.12, height - SEAT + 0.08, CAST)
  // Two plain panels where the posters are, a little in front of the back.
  for (const side of [-1, 1])
    bar(
      add,
      at(side * 0.06, back - 0.17, height - 0.06),
      at(side * (far - 0.08), back - 0.17, height - 0.06),
      0.03,
      0.46,
      POSTER,
    )
  for (const side of [-1, 1])
    bar(
      add,
      at(side * 0.6 - 0.1, 0, SEAT - 0.08),
      at(side * 0.6 + 0.1, 0, SEAT - 0.08),
      0.5,
      SEAT - 0.08 + buried,
      CONCRETE,
    )
}

function slatted(add: Piece, toward: number, buried: number) {
  const at = placed(toward)
  const { length, width, height } = seatKinds.slatted
  const [far, out] = [length / 2, width / 2]
  for (let i = 0; i < 5; i++) {
    const across = -out + 0.06 + i * 0.13
    bar(add, at(-far, across, SEAT), at(far, across, SEAT), 0.1, 0.04, CHAR)
  }
  for (let i = 0; i < 4; i++) {
    const up = height - i * 0.11
    bar(add, at(-far, out - 0.05, up), at(far, out - 0.05, up), 0.03, 0.08, CHAR)
  }
  for (const ahead of [-far + 0.2, 0, far - 0.2]) {
    const leg = (right: number, top: number) =>
      bar(add, at(ahead - 0.03, right, top), at(ahead + 0.03, right, top), 0.06, top + buried, CHAR)
    leg(-out + 0.1, SEAT - 0.04)
    leg(out - 0.05, height - 0.04)
    bar(add, at(ahead, -out + 0.07, SEAT - 0.04), at(ahead, out - 0.05, SEAT - 0.04), 0.05, 0.05, CHAR)
  }
}

function wooden(add: Piece, toward: number, buried: number) {
  const at = placed(toward)
  const { length, width, height } = seatKinds.wooden
  const [far, out] = [length / 2, width / 2]
  for (const across of [-out + 0.12, 0.04]) bar(add, at(-far, across, SEAT), at(far, across, SEAT), 0.22, 0.05, WOOD)
  for (const up of [height, height - 0.19])
    bar(add, at(-far, out - 0.06, up), at(far, out - 0.06, up), 0.05, 0.16, WOOD)
  for (const side of [-1, 1]) {
    const leg = (right: number, top: number) => {
      const ahead = side * (far - 0.12)
      bar(add, at(ahead - 0.05, right, top), at(ahead + 0.05, right, top), 0.1, top + buried, CHAR)
    }
    leg(-out + 0.12, SEAT - 0.05)
    leg(out - 0.12, height - 0.03)
  }
}

function picnic(add: Piece, toward: number, buried: number) {
  const at = placed(toward)
  const { length, width, height } = seatKinds.picnic
  const [far, out] = [length / 2, width / 2 - 0.16]
  bar(add, at(-far, 0, height), at(far, 0, height), 0.76, 0.09, CAST)
  for (const side of [-1, 1]) {
    bar(add, at(-far, side * out, SEAT), at(far, side * out, SEAT), 0.32, 0.08, CAST)
    // An end: a wall under the table, a foot under each bench and a beam between them.
    const [from, to] = [0.62 * side - 0.07, 0.62 * side + 0.07]
    bar(add, at(from, 0, height - 0.09), at(to, 0, height - 0.09), 0.5, height - 0.09 + buried, CONCRETE)
    bar(add, at(from, 0, SEAT - 0.08), at(to, 0, SEAT - 0.08), 2 * out, 0.12, CONCRETE)
    for (const foot of [-1, 1])
      bar(add, at(from, foot * out, SEAT - 0.08), at(to, foot * out, SEAT - 0.08), 0.24, SEAT - 0.08 + buried, CONCRETE)
  }
}

function round(add: Piece, toward: number, buried: number) {
  const { length, height } = seatKinds.round
  turned(
    add,
    [
      [0.06, -buried],
      [0.06, 0.7],
      [0.54, 0.7],
      [0.54, 0.75],
      [0, 0.75],
    ],
    METAL,
    16,
  )
  for (let i = 0; i < 4; i++) {
    const at = placed(toward + 90 * i)
    const back = length / 2
    bar(add, at(back - 0.46, 0, SEAT), at(back - 0.02, 0, SEAT), 0.44, 0.04, METAL)
    bar(add, at(back - 0.04, 0, height), at(back, 0, height), 0.44, height - SEAT + 0.04, METAL)
    // The leg goes down from the post and up again to its seat.
    bar(add, at(0, 0, 0.4), at(back - 0.34, 0, 0.1), 0.06, 0.06, METAL)
    bar(add, at(back - 0.34, 0, SEAT - 0.04), at(back - 0.28, 0, SEAT - 0.04), 0.06, SEAT - 0.04 + buried, METAL)
  }
}

const draw = { advert, slatted, wooden, picnic, round }

/** Those on a terrace that is part of the buildings, by id. */
export const onDeck: ReadonlySet<string> = new Set(seats.filter(({ deck }) => deck !== undefined).map(({ id }) => id))

/**
 * Draws each seat on its own ground. `buried` is 0 for the copy that a floor draws over its rooms, where what
 * stands on the building's own deck would hang in the air, so it is left out.
 */
export function drawSeats(start: Start, grounds: readonly number[], buried: number, without?: ReadonlySet<string>) {
  for (const [i, { id, kind, at, toward, deck }] of seats.entries())
    if (!without?.has(id) && (deck === undefined || buried))
      draw[kind](start(at, deck ?? grounds[i]), toward, deck === undefined ? buried : 0)
}
