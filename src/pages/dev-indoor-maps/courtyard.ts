/**
 * The lamp posts and the fire circle in and beside the main courtyard.
 *
 * Neither is in the Revit model. Sizes come from photographs, and places from the lidar survey of July 2024 and the
 * aerial photo of 2026 (docs/indoor-maps.md, "Lamp posts and the fire circle"). Only what was photographed is here:
 * `outdoorPieces.ts` has the other lights on campus. Each piece stands on the map's own ground.
 */
import { CONCRETE, GLOBE, shade, STEEL, turned, type Piece, type RGB, type Ring, type Start, type XY } from './solids'

/** From the Bookstore side round to the walk across the ring road. */
export const lampPosts: readonly XY[] = [
  [-122.8134232, 53.8922882],
  [-122.813652, 53.8923225],
  [-122.8137131, 53.8924408],
  [-122.8135529, 53.8925476],
  [-122.813324, 53.8925056],
  [-122.8132629, 53.8923912],
  [-122.8130035, 53.892437],
  [-122.8127009, 53.8924382],
  [-122.8125839, 53.8926239],
]
/** In metres, by street photos from the summer: 5.4 to 5.9. */
export const LAMP_HEIGHT = 5.6

export const fireCircle = {
  at: [-122.8131077, 53.8925349] as XY,
  /** Metres from the middle to the inside and outside of the benches. */
  inner: 2,
  outer: 2.4,
  seat: 0.45,
  /** Each pair of curved benches, in degrees anticlockwise from east. The two gaps face each other. */
  benches: [
    [100, 172],
    [174, 246],
    [283, 356],
    [358, 431],
  ] as readonly XY[],
  pit: { inner: 0.55, outer: 0.76, height: 0.35, blocks: 18 },
}

/** The blocks of the fire pit, no two side by side the same. */
const STONES: readonly RGB[] = [
  [103, 105, 109],
  [116, 118, 121],
  [94, 97, 102],
]
const ASH: RGB = [58, 56, 55]
/** Metres each piece reaches into the ground, so a slope never shows under it. */
export const BURIED = 0.6

/** The outline of a white ball half a metre across, its top at `top`. */
export const ball = (top: number, rings = 6): Ring[] =>
  Array.from({ length: rings + 1 }, (_, i) => {
    const angle = (Math.PI * i) / rings - Math.PI / 2
    return [i % rings ? 0.24 * Math.cos(angle) : 0, top - 0.24 + 0.24 * Math.sin(angle)]
  })

/** A round lamp on a post, `top` metres tall. `sides` is how round it is. */
export function lantern(add: Piece, buried: number, top = LAMP_HEIGHT, sides = 12) {
  // The flared foot, its collar and the pole up to the lantern's box.
  turned(
    add,
    [
      [0.19, -buried],
      [0.19, 0],
      [0.1, 0.16],
      [0.1, 0.52],
      [0.06, 0.54],
      [0.055, top - 0.72],
      [0.09, top - 0.7],
      [0.09, top - 0.48],
      [0, top - 0.48],
    ],
    STEEL,
    sides - 2,
  )
  turned(add, ball(top, sides - 2), GLOBE, sides)
  // The hoop round the globe, carried on four arms.
  turned(
    add,
    [
      [0.26, top - 0.24],
      [0.3, top - 0.24],
      [0.3, top - 0.2],
      [0.26, top - 0.2],
      [0.26, top - 0.24],
    ],
    STEEL,
    sides,
  )
  for (let i = 0; i < 4; i++) {
    const middle = (i * Math.PI) / 2
    turned(
      add,
      [
        [0.08, top - 0.5],
        [0.21, top - 0.42],
        [0.29, top - 0.22],
      ],
      STEEL,
      1,
      middle - 0.12,
      middle + 0.12,
    )
  }
}

function fire(add: Piece, buried: number) {
  const { inner, outer, seat, benches, pit } = fireCircle
  for (const [from, to] of benches) {
    const [a, b] = [(from * Math.PI) / 180, (to * Math.PI) / 180]
    turned(
      add,
      [
        [outer, -buried],
        [outer, seat],
        [inner, seat],
        [inner, -buried],
      ],
      CONCRETE,
      12,
      a,
      b,
    )
    for (const [angle, out] of [
      [a, -1],
      [b, 1],
    ]) {
      const [c, s] = [Math.cos(angle), Math.sin(angle)]
      const light = shade(-out * s, out * c)
      for (const [r, up] of [
        [inner, -buried],
        [outer, -buried],
        [outer, seat],
        [inner, -buried],
        [outer, seat],
        [inner, seat],
      ])
        add(r * c, r * s, up, CONCRETE, light)
    }
  }
  // Two courses of split blocks, the upper over the joints of the lower.
  const half = pit.height / 2
  for (const [course, low, high] of [
    [0, -buried, half],
    [1, half, pit.height],
  ])
    for (let i = 0; i < pit.blocks; i++) {
      const from = ((i + course / 2) * 2 * Math.PI) / pit.blocks
      const ring: Ring[] = [
        [pit.outer, low],
        [pit.outer, high],
        [pit.inner, high],
        [pit.inner, Math.max(low, 0.08)],
      ]
      turned(add, ring, STONES[(i + course) % STONES.length], 1, from, from + (2 * Math.PI) / pit.blocks)
    }
  turned(
    add,
    [
      [pit.inner, 0.08],
      [0, 0.08],
    ],
    ASH,
    24,
  )
}

/** Every piece's place, the fire circle last. */
export const courtyardPlaces: readonly XY[] = [...lampPosts, fireCircle.at]

/** Draw them all. `grounds` holds the height in metres under each of `courtyardPlaces`. */
export function courtyardPieces(
  start: Start,
  grounds: readonly number[],
  buried: number,
  without?: ReadonlySet<string>,
) {
  courtyardPlaces.forEach((place, i) => {
    if (place === fireCircle.at && without?.has('fire-circle')) return
    const add = start(place, grounds[i])
    if (place === fireCircle.at) fire(add, buried)
    else lantern(add, buried)
  })
}
