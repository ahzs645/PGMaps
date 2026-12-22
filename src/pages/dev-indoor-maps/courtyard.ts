/**
 * The lamp posts and the fire circle in and beside the main courtyard.
 *
 * Neither is in the Revit model. Positions and sizes come from photographs matched to the campus
 * model (docs/indoor-maps.md, "Lamp posts and the fire circle"). Only what was photographed is here:
 * other lamps stand elsewhere on campus. Each piece stands on the map's own ground.
 */
import type { Frame } from './mapFloors'
import { drawnRgb } from './presentation'

type XY = [number, number]
type RGB = readonly [number, number, number]

/** From the Bookstore side round to the walk across the ring road. */
export const lampPosts: readonly XY[] = [
  [-122.8134061, 53.8922953],
  [-122.8136329, 53.8923286],
  [-122.8136996, 53.8924483],
  [-122.8135412, 53.8925516],
  [-122.813314, 53.8925143],
  [-122.8132488, 53.8923984],
  [-122.8129948, 53.8924464],
  [-122.8127089, 53.892448],
  [-122.8126145, 53.8926262],
]
export const LAMP_HEIGHT = 4.8

export const fireCircle = {
  at: [-122.8130925, 53.8925425] as XY,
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
  pit: { inner: 0.55, outer: 0.76, height: 0.35 },
}

const STEEL: RGB = [31, 94, 92]
const GLOBE: RGB = [240, 238, 224]
const CONCRETE: RGB = [168, 167, 160]
const STONE: RGB = [103, 105, 109]
const ASH: RGB = [58, 56, 55]
/** Metres each piece reaches into the ground, so a slope never shows under it. */
export const BURIED = 0.6

type Ring = readonly [radius: number, height: number]
type Piece = (x: number, y: number, up: number, colour: RGB, facing: number) => void

/** Light from one side, so a round post does not read as a flat strip. */
const shade = (east: number, north: number) => 0.86 + 0.14 * (-0.6 * east + 0.8 * north)

/** A surface turned about the vertical through the middle, between two angles in radians. */
function turned(add: Piece, profile: readonly Ring[], colour: RGB, sides: number, from = 0, to = 2 * Math.PI) {
  const at = (i: number) => from + ((to - from) * i) / sides
  for (let i = 0; i < sides; i++) {
    const [a, b] = [at(i), at(i + 1)]
    for (let k = 1; k < profile.length; k++) {
      const [[r, h], [s, j]] = [profile[k - 1], profile[k]]
      // An outward face rises along the profile and an inward one falls. The more level it is, the
      // more it is lit from above, so the globes look round from any side.
      const slope = Math.hypot(s - r, j - h)
      const side = (j - h) / slope
      const middle = (a + b) / 2
      const above = Math.max(0, (r - s) / slope)
      const light = above + (1 - above) * shade(side * Math.cos(middle), side * Math.sin(middle))
      const corner = (radius: number, angle: number, up: number) =>
        add(radius * Math.cos(angle), radius * Math.sin(angle), up, colour, light)
      if (r)
        for (const p of [
          [r, a, h],
          [r, b, h],
          [s, b, j],
        ] as const)
          corner(...p)
      if (s)
        for (const p of [
          [r, a, h],
          [s, b, j],
          [s, a, j],
        ] as const)
          corner(...p)
    }
  }
}

function lamp(add: Piece, buried: number) {
  const top = LAMP_HEIGHT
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
    10,
  )
  const globe: Ring[] = Array.from({ length: 11 }, (_, i) => {
    const angle = (Math.PI * i) / 10 - Math.PI / 2
    return [i % 10 ? 0.24 * Math.cos(angle) : 0, top - 0.24 + 0.24 * Math.sin(angle)]
  })
  turned(add, globe, GLOBE, 12)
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
    12,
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
  turned(
    add,
    [
      [pit.outer, -buried],
      [pit.outer, pit.height],
      [pit.inner, pit.height],
      [pit.inner, 0.08],
    ],
    STONE,
    24,
  )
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

/**
 * Interleaved position and colour in the main building's frame. `grounds` holds the height in metres
 * under each of `courtyardPlaces`. A floor's drawing has no ground to hide the `buried` part.
 */
export function courtyardVertices(
  frame: Pick<Frame, 'locate' | 'metre'>,
  dark: boolean,
  grounds: readonly number[],
  buried: number,
) {
  const out: number[] = []
  // Height and distance keep separate scales in the building's frame.
  const metre = 1 / (2 * Math.PI * 6378137 * Math.cos((fireCircle.at[1] * Math.PI) / 180))
  courtyardPlaces.forEach((place, i) => {
    const [x, y, z] = frame.locate(place, grounds[i])
    const add: Piece = (east, north, up, colour, light) => {
      const lit = colour.map((c) => c * light)
      out.push(x + east * metre, y - north * metre, z + up * frame.metre, ...drawnRgb(lit, dark).map((c) => c / 255))
    }
    if (place === fireCircle.at) fire(add, buried)
    else lamp(add, buried)
  })
  return new Float32Array(out)
}
