/**
 * What stands in the David Douglas Botanical Garden between Lots A and B: its two arched bridges, the Rotary Pavilion,
 * the arbour over the brick walk and the sculpture behind it. `docs/indoor-maps.md` says which sizes were measured.
 */
import { arch, type Bridge } from './bridgeDecks'
import { bar, BEAM, CONCRETE, GREY, placed, slab, TIMBER, turned, type Piece, type RGB, type Vector } from './solids'

const PLANKS: RGB = [196, 184, 162]
const GAP: RGB = [178, 166, 146]
const POST: RGB = [176, 172, 160]
const ROOF: RGB = [104, 112, 116]
const STONE: RGB = [120, 120, 118]
const RUST: RGB = [104, 84, 72]

const bridgeKinds = {
  /** Two deep curved beams, planks, doubled grey posts and three rails. */
  long: { beam: 0.55, posts: 16, height: 1, rails: [0.98, 0.66, 0.34], tie: true, upright: POST },
  /** One curved rail on thin uprights. */
  short: { beam: 0.16, posts: 7, height: 0.85, rails: [0.85], tie: false, upright: BEAM },
} as const

export function bridge(add: Piece, { kind, width, rise }: Bridge, [east, north, up]: Vector, buried: number) {
  const { beam, posts, height, rails, tie, upright } = bridgeKinds[kind]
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
    bar(add, at(a, 0, 0), at(b, 0, 0), width - 0.2, 0.08, i % 2 ? PLANKS : GAP)
    for (const left of [-1, 1]) {
      bar(add, at(a, left * (side - 0.2), -0.08), at(b, left * (side - 0.2), -0.08), 0.18, beam, TIMBER)
      for (const over of rails)
        bar(add, at(a, left * side, over), at(b, left * side, over), 0.06, kind === 'long' ? 0.13 : 0.06, TIMBER)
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
      [0.16, TIMBER],
    ] as const)
      slab(add, [under(from, -out, down), under(to, -out, down), under(to, out, down), under(from, out, down)], colour)
    for (const side of [-out, out]) bar(add, under(from, side, -0.01), under(to, side, -0.01), 0.08, 0.2, BEAM)
  }
  for (const eave of [-far, far]) bar(add, under(eave, -out, -0.01), under(eave, out, -0.01), 0.08, 0.2, BEAM)
  // Beams across the roof, on the two that run out from the columns.
  for (const ahead of [-3.3, -0.4, 1.4, 3.2])
    bar(add, under(ahead, -out + 0.5, 0.17), under(ahead, out - 0.5, 0.17), 0.2, 0.34, BEAM)
  for (const right of [-2.2, 2.2]) {
    const post = (up: number, wide: number, deep: number, colour: RGB) =>
      bar(add, at(valley - wide / 2, right, up), at(valley + wide / 2, right, up), wide, deep, colour)
    for (const [from, to] of [
      [0.45 - far, valley],
      [valley, far - 0.45],
    ])
      bar(add, under(from, right, 0.5), under(to, right, 0.5), 0.26, 0.42, TIMBER)
    post(9.5, 0.4, 9.5 - 5, TIMBER)
    post(5, 0.55, 5, TIMBER)
    // The foot is boxed in, wider towards the ground.
    post(0.75, 0.85, 0.75, BEAM)
    post(0.3, 1.35, 0.3 + buried, BEAM)
    post(10.25, 0.08, 0.75, GREY)
    for (const ahead of [valley - 1.9, valley + 2.3])
      bar(add, at(valley, right, 3.1), at(ahead, right, top(ahead) - 0.8), 0.18, 0.24, TIMBER)
    const aside = right - Math.sign(right) * 1.6
    bar(add, at(valley, right, 3.4), at(valley, aside, 4.9), 0.18, 0.24, TIMBER)
    for (const ahead of [0.3 - far, far - 0.3])
      bar(add, at(valley, right, 9.3), under(ahead, Math.sign(right) * (out - 0.3), 0), 0.03, 0.03, GREY)
  }
}

/** Timbers on two stone feet over the walk, which goes through along `toward`. `width` is over their ends. */
export function arbour(add: Piece, { toward, length, width }: Sized, buried: number) {
  const at = placed(toward)
  const [far, out] = [length / 2, width / 2]
  const post = 1.2
  const top = (right: number) => 2.75 - 0.35 * (right / out) ** 2
  for (const side of [-1, 1]) {
    const upright = (up: number, wide: number, deep: number, ahead: number, colour: RGB) =>
      bar(add, at(ahead - wide / 2, side * post, up), at(ahead + wide / 2, side * post, up), wide, deep, colour)
    upright(0.35, 0.72, 0.35 + buried, 0, STONE)
    upright(0.8, 0.58, 0.45, 0, STONE)
    for (const ahead of [-0.14, 0.14]) {
      upright(top(post) - 0.1, 0.16, top(post) - 0.9, ahead, TIMBER)
      // A curved brace to the middle of the beam.
      const curve = Array.from({ length: 5 }, (_, i): [number, number] => {
        const turn = (Math.PI * i) / 8
        return [side * (post - 0.75 * (1 - Math.cos(turn))), 1.6 + 0.85 * Math.sin(turn)]
      })
      for (let i = 1; i < curve.length; i++)
        bar(add, at(ahead, ...curve[i - 1]), at(ahead, ...curve[i]), 0.1, 0.14, TIMBER)
    }
  }
  const spots = Array.from({ length: 8 }, (_, i) => (i / 4 - 0.875) * out)
  for (const ahead of [-0.24, 0.24])
    for (let i = 0; i < 10; i++) {
      const [a, b] = [i, i + 1].map((k) => (k / 5 - 1) * out)
      bar(add, at(ahead, a, top(a)), at(ahead, b, top(b)), 0.09, 0.2, TIMBER)
    }
  for (const right of spots)
    bar(add, at(-far, right, top(right) + 0.12), at(far, right, top(right) + 0.12), 0.09, 0.14, BEAM)
}

/** A metal tree on a stone foot. */
export function sculpture(add: Piece, { toward, length }: Sized, buried: number) {
  const from = ((90 - toward) * Math.PI) / 180 + Math.PI / 4
  const foot = length / Math.SQRT2
  turned(
    add,
    [
      [foot, -buried],
      [foot * 0.8, 1.2],
      [0, 1.2],
    ],
    STONE,
    4,
    from,
    from + 2 * Math.PI,
  )
  bar(add, [-0.05, 0, 3], [0.05, 0, 3], 0.1, 1.8, RUST)
  for (let i = 0; i < 9; i++) {
    const [angle, up] = [i * 2.4, 1.9 + i * 0.14]
    const reach = 0.65 - i * 0.05
    bar(add, [0, 0, up], [reach * Math.cos(angle), reach * Math.sin(angle), up + 0.25], 0.05, 0.05, RUST)
  }
}
