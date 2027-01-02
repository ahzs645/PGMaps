/**
 * What stands in the David Douglas Botanical Garden between Lots A and B: its two arched bridges, the Rotary Pavilion,
 * the arbour over the brick walk and the sculpture behind it. `docs/indoor-maps.md` says which sizes were measured.
 */
import { arch, type Bridge } from './bridgeDecks'
import { bar, CONCRETE, GREY, placed, slab, TIMBER, turned, type Piece, type RGB, type Vector } from './solids'

const PLANKS: RGB = [196, 184, 162]
const GAP: RGB = [178, 166, 146]
const POST: RGB = [176, 172, 160]
const ROOF: RGB = [104, 112, 116]
const STONE: RGB = [142, 142, 140]
const CAP: RGB = [168, 164, 156]
const LIGHT_STONE: RGB = [186, 180, 168]
const RUST: RGB = [140, 74, 50]
const HONEY: RGB = [190, 116, 62]
/** The Rotary Pavilion's dark stained wood, the edge of its roof and the steel over its columns. */
const STAINED: RGB = [116, 64, 48]
const STAIN: RGB = [92, 52, 42]
const COPPER: RGB = [176, 118, 70]
const MAST: RGB = [104, 110, 112]
/** The short bridge's boards and rails. */
const RED: RGB = [150, 72, 58]
const RED_GAP: RGB = [136, 62, 50]

const bridgeKinds = {
  /** Two deep curved beams, planks, doubled grey posts and three rails. */
  long: {
    ...{ beam: 0.55, posts: 16, height: 1, rails: [0.98, 0.66, 0.34], tie: true, upright: POST },
    ...{ planks: [PLANKS, GAP], rail: { wide: 0.06, deep: 0.13, colour: TIMBER } },
  },
  /** One flat curved rail on a few posts, stained red-brown all over. */
  short: {
    ...{ beam: 0.16, posts: 5, height: 0.85, rails: [0.89], tie: false, upright: RED_GAP },
    ...{ planks: [RED, RED_GAP], rail: { wide: 0.14, deep: 0.05, colour: RED } },
  },
} as const

export function bridge(add: Piece, { kind, width, rise }: Bridge, [east, north, up]: Vector, buried: number) {
  const { beam, posts, height, rails, tie, upright, planks, rail } = bridgeKinds[kind]
  const run = Math.hypot(east, north)
  const [c, s] = [east / run, north / run]
  /** `over` the deck and to the `left` of its middle. */
  const at = (t: number, left: number, over: number): Vector => [
    east * t - s * left,
    north * t + c * left,
    up * t + arch(rise, t) + 0.05 + over,
  ]
  const parts = kind === 'long' ? 24 : 8
  const side = width / 2 - 0.05
  for (let i = 0; i < parts; i++) {
    const [a, b] = [i / parts, (i + 1) / parts]
    bar(add, at(a, 0, 0), at(b, 0, 0), width - 0.2, 0.08, planks[(i + 1) % 2])
    for (const left of [-1, 1]) {
      bar(add, at(a, left * (side - 0.2), -0.08), at(b, left * (side - 0.2), -0.08), 0.18, beam, rail.colour)
      for (const over of rails)
        bar(add, at(a, left * side, over), at(b, left * side, over), rail.wide, rail.deep, rail.colour)
    }
  }
  for (const left of [-1, 1]) {
    for (let i = 0; i < posts; i++) {
      const t = 0.01 + (0.98 * i) / (posts - 1)
      const pair = tie ? [-0.1, 0.1] : [0]
      for (const along of pair) {
        const [x, y, z] = at(t + along / run, left * (side + 0.05), height)
        bar(add, [x - c * 0.035, y - s * 0.035, z], [x + c * 0.035, y + s * 0.035, z], 0.07, height + 0.2, upright)
      }
    }
    // A thin rod from end to end under the arch.
    if (tie) bar(add, at(0.03, left * (side - 0.2), -0.55), at(0.97, left * (side - 0.2), -0.55), 0.04, 0.04, GREY)
  }
  for (const [a, b] of [
    [0, 0.03],
    [0.97, 1],
  ])
    bar(add, at(a, 0, -0.08), at(b, 0, -0.08), width, 1 + buried, CONCRETE)
}

type Sized = { toward: number; length: number; width: number }

/** Two columns go up through the roof, which is lowest over them and highest ahead. */
export function rotaryPavilion(add: Piece, { toward, length, width }: Sized, buried: number) {
  const at = placed(toward)
  const [far, out] = [length / 2, width / 2]
  const valley = -far / 3
  const top = (ahead: number) =>
    5.2 + (ahead < valley ? (0.2 * (valley - ahead)) / (valley + far) : (1.2 * (ahead - valley)) / (far - valley))
  const under = (ahead: number, right: number, down: number) => at(ahead, right, top(ahead) - down)
  for (const [from, to] of [
    [-far, valley],
    [valley, far],
  ]) {
    for (const [down, colour] of [
      [0, ROOF],
      [0.16, STAINED],
    ] as const)
      slab(add, [under(from, -out, down), under(to, -out, down), under(to, out, down), under(from, out, down)], colour)
    for (const side of [-out, out]) bar(add, under(from, side, -0.01), under(to, side, -0.01), 0.08, 0.2, COPPER)
  }
  for (const eave of [-far, far]) bar(add, under(eave, -out, -0.01), under(eave, out, -0.01), 0.08, 0.2, COPPER)
  // Beams across the roof, on the two that run out from the columns.
  for (const ahead of [-3.3, -0.4, 1.4, 3.2])
    bar(add, under(ahead, -out + 0.5, 0.17), under(ahead, out - 0.5, 0.17), 0.2, 0.34, STAIN)
  for (const right of [-2.2, 2.2]) {
    const post = (up: number, wide: number, deep: number, colour: RGB) =>
      bar(add, at(valley - wide / 2, right, up), at(valley + wide / 2, right, up), wide, deep, colour)
    for (const [from, to] of [
      [0.45 - far, valley],
      [valley, far - 0.45],
    ])
      bar(add, under(from, right, 0.5), under(to, right, 0.5), 0.26, 0.42, STAINED)
    post(8.5, 0.42, 8.5 - 5, STAINED)
    post(5, 0.55, 5, STAINED)
    for (const up of [1.9, 2.9, 3.9]) post(up, 0.57, 0.05, GREY)
    post(7.4, 0.44, 0.05, GREY)
    // A steel mast in the top of it, with a thin rod.
    post(10.3, 0.2, 1.8, MAST)
    post(11.3, 0.05, 1, MAST)
    // Its foot is six-sided: a low seat all round, and boards that slope up to the column.
    const [x, y] = at(valley, right, 0)
    const turn = ((90 - toward) * Math.PI) / 180
    const foot: Piece = (east, north, up, colour, facing) => add(east + x, north + y, up, colour, facing)
    turned(
      foot,
      [
        [0.75, -buried],
        [0.75, 0.4],
        [0.52, 0.4],
        [0.36, 1.1],
        [0, 1.1],
      ],
      STAIN,
      6,
      turn,
      turn + 2 * Math.PI,
    )
    for (const ahead of [valley - 1.9, valley + 2.3])
      bar(add, at(valley, right, 3.1), at(ahead, right, top(ahead) - 0.8), 0.18, 0.24, STAINED)
    const aside = right - Math.sign(right) * 1.6
    bar(add, at(valley, right, 3.4), at(valley, aside, 4.9), 0.18, 0.24, STAINED)
    for (const ahead of [0.3 - far, far - 0.3])
      bar(add, at(valley, right, 8.6), under(ahead, Math.sign(right) * (out - 0.3), 0), 0.03, 0.03, GREY)
  }
}

/** Curved timbers on two stone piers beside the walk, which goes through along `toward`. `width` is over their ends. */
export function arbour(add: Piece, { toward, length, width }: Sized, buried: number) {
  const at = placed(toward)
  const [far, out] = [length / 2, width / 2]
  const post = 1.1
  const pier = 0.73
  const top = (right: number) => 2.76 - 0.19 * (right / out) ** 2
  for (const side of [-1, 1]) {
    // The piers are a little wider at the ground, with a flat cap.
    const spot = (ahead: number, right: number, up: number, spread: number) =>
      at(ahead * (0.55 + spread), side * post + right * (0.25 + spread), up)
    const around = [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
    ] as const
    around.forEach(([a, r], i) => {
      const [b, q] = around[(i + 1) % 4]
      slab(add, [spot(a, r, -buried, 0.06), spot(b, q, -buried, 0.06), spot(b, q, pier, 0), spot(a, r, pier, 0)], STONE)
    })
    bar(add, at(-0.6, side * post, pier + 0.02), at(0.6, side * post, pier + 0.02), 0.6, 0.08, CAP)
    for (const ahead of [-0.4, 0.4]) {
      bar(
        add,
        at(ahead - 0.09, side * post, top(post)),
        at(ahead + 0.09, side * post, top(post)),
        0.18,
        top(post) - pier,
        HONEY,
      )
      // A curved brace to the middle of the beam.
      const curve = Array.from({ length: 5 }, (_, i): [number, number] => {
        const turn = (Math.PI * i) / 8
        return [side * (post - 0.65 * (1 - Math.cos(turn))), 1.6 + 0.93 * Math.sin(turn)]
      })
      for (let i = 1; i < curve.length; i++)
        bar(add, at(ahead, ...curve[i - 1]), at(ahead, ...curve[i]), 0.1, 0.14, HONEY)
    }
  }
  // A beam on each side of each pair of posts, the inner ones a little shorter.
  for (const ahead of [-0.54, -0.26, 0.26, 0.54])
    for (let i = 0; i < 10; i++) {
      const [a, b] = [i, i + 1].map((k) => (k / 5 - 1) * out * (Math.abs(ahead) > 0.4 ? 1 : 0.92))
      bar(add, at(ahead, a, top(a)), at(ahead, b, top(b)), 0.09, 0.2, HONEY)
    }
  for (let i = 0; i < 7; i++) {
    const right = (i / 3 - 1) * (out - 0.15)
    bar(add, at(-far, right, top(right) + 0.12), at(far, right, top(right) + 0.12), 0.09, 0.14, HONEY)
  }
}

/** A steel tree with a round stone held at its foot, on a pedestal that narrows upwards. */
export function sculpture(add: Piece, { toward, length }: Sized, buried: number) {
  const from = ((90 - toward) * Math.PI) / 180 + Math.PI / 4
  const foot = length / Math.SQRT2
  turned(
    add,
    [
      [foot, -buried],
      [foot * 0.72, 1.15],
      [0, 1.15],
    ],
    LIGHT_STONE,
    4,
    from,
    from + 2 * Math.PI,
  )
  turned(
    add,
    [
      [0.06, 1.28],
      [0.15, 1.36],
      [0.18, 1.47],
      [0.13, 1.6],
      [0, 1.66],
    ],
    STONE,
    8,
  )
  // The cage round the stone.
  for (let i = 0; i < 4; i++) {
    const angle = from + (i * Math.PI) / 2
    const spot = (reach: number, up: number): Vector => [reach * Math.cos(angle), reach * Math.sin(angle), up]
    bar(add, spot(0.12, 1.16), spot(0.2, 1.45), 0.04, 0.04, RUST)
    bar(add, spot(0.2, 1.45), spot(0.03, 1.75), 0.04, 0.04, RUST)
  }
  bar(add, [-0.02, 0, 2.75], [0.02, 0, 2.75], 0.04, 1.1, RUST)
  for (let i = 0; i < 16; i++) {
    const [angle, up] = [i * 2.4, 1.76 + i * 0.047]
    const reach = 0.22 - i * 0.007
    bar(add, [0, 0, up], [reach * Math.cos(angle), reach * Math.sin(angle), up + 0.08], 0.03, 0.08, RUST)
  }
}
