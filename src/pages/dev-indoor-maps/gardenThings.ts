/**
 * What stands low in the two botanical gardens, on the ground the map draws: walls of blocks, boulders, timber edges,
 * raised beds, the garden society's shed, the log frame of the community garden and the terrace under the Rotary
 * Pavilion. `campus-gardens.json` has the places, measured on the aerial photo of 2026 and the lidar survey of 2024.
 * `docs/indoor-maps.md` ("What the gardens hold") says how. No DOM.
 */
import raw from './campus-gardens.json'
import { bar, CONCRETE, placed, slab, turned, type Piece, type RGB, type Vector, type XY } from './solids'
import type { StandingThing } from './standing'

type Look = 'simple' | 'real'
type Dated = { id: string; since: number }
type Sized = Dated & { at: XY; toward: number; length: number; width: number }
/** From one end to the other, and metres to its level top over the ground at its middle. */
export type WallRun = readonly [lng: number, lat: number, toLng: number, toLat: number, high: number]
/** Where it is, and metres across and up. */
export type Stone = readonly [lng: number, lat: number, across: number, high: number]
export const gardens = raw as unknown as {
  format: 'campus-gardens'
  walls: (Dated & { runs: WallRun[] })[]
  stonesSince: number
  stones: Stone[]
  timberBeds: (Dated & { outline: XY[]; boards: [XY, XY][] })[]
  /** Edged with a stone cap, or with thin boards. */
  raisedBeds: (Dated & { outline: XY[]; high: number; edge?: 'board' })[]
  /** Level boards on posts, along a line. */
  screens: (Dated & { line: XY[]; high: number })[]
  sheds: (Sized & { eave: number; ridge: number })[]
  logFrames: (Sized & { eave: number; ridge: number })[]
  terraces: (Dated & { at: XY; toward: number })[]
}

const paints: Record<
  Look,
  Record<
    | 'block'
    | 'blockToo'
    | 'cap'
    | 'stone'
    | 'stoneToo'
    | 'timber'
    | 'board'
    | 'edge'
    | 'soil'
    | 'siding'
    | 'roof'
    | 'log',
    RGB
  >
> = {
  simple: {
    ...{ block: [186, 182, 176], blockToo: [186, 182, 176], cap: [172, 168, 162] },
    ...{ stone: [206, 204, 196], stoneToo: [194, 192, 186], timber: [150, 138, 126], board: [196, 176, 150] },
    ...{ soil: [186, 174, 156], siding: [212, 214, 214], roof: [182, 188, 190], log: [196, 162, 128] },
    edge: [200, 190, 172],
  },
  real: {
    ...{ block: [138, 126, 114], blockToo: [124, 113, 103], cap: [104, 98, 94] },
    ...{ stone: [188, 187, 181], stoneToo: [170, 169, 164], timber: [66, 54, 48], board: [184, 130, 76] },
    ...{ soil: [92, 74, 58], siding: [204, 206, 206], roof: [150, 160, 162], log: [172, 98, 52] },
    edge: [172, 156, 132],
  },
}

const METRE_LAT = 111_300
const eastNorth = (from: XY, to: XY): [number, number] => [
  (to[0] - from[0]) * METRE_LAT * Math.cos((from[1] * Math.PI) / 180),
  (to[1] - from[1]) * METRE_LAT,
]
const midway = (a: XY, b: XY): XY => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

/** Metres up one course of blocks, and through the wall. */
const COURSE = 0.2
const THICK = 0.3
/** How far a wall goes down past its middle, as the ground falls along it. */
const DOWN = 0.7

export function wallThing(runs: readonly WallRun[], look: Look): StandingThing {
  const { block, blockToo, cap } = paints[look]
  const middles = runs.map(([lng, lat, toLng, toLat]) => midway([lng, lat], [toLng, toLat]))
  return {
    places: middles,
    draw(start, grounds, buried) {
      runs.forEach(([, , toLng, toLat, high], i) => {
        const add = start(middles[i], grounds[i])
        const [east, north] = eastNorth(middles[i], [toLng, toLat])
        // A little past each end, so that two runs meet at a bend.
        const share = 1 + 0.1 / Math.hypot(east, north)
        const course = (top: number, deep: number, wide: number, colour: RGB) =>
          bar(add, [-east * share, -north * share, top], [east * share, north * share, top], wide, deep, colour)
        const foot = buried ? -DOWN : 0
        course(high, 0.08, THICK + 0.06, cap)
        if (look === 'simple') return course(high - 0.08, high - 0.08 - foot, THICK, block)
        for (let top = high - 0.08, row = 0; top > foot + 0.01; top -= COURSE, row++)
          course(top, Math.min(COURSE, top - foot), THICK, row % 2 ? blockToo : block)
      })
    },
  }
}

/** The same number between 0 and 1 for the same place every time. */
const chance = (lng: number, lat: number) => {
  const n = Math.sin(lng * 91_283.17 + lat * 47_911.73) * 43_758.5453
  return n - Math.floor(n)
}

/** A rounded boulder. The shape is a drawing. Its place and its size across were measured. */
function boulder(add: Piece, across: number, high: number, turn: number, colour: RGB, foot: number) {
  const reach = across / 2
  turned(
    add,
    [
      [reach * 0.85, foot],
      [reach, high * 0.4],
      [reach * 0.62, high * 0.86],
      [0, high],
    ],
    colour,
    6,
    turn,
    turn + 2 * Math.PI,
  )
}

export const stoneThing = ([lng, lat, across, high]: Stone, look: Look): StandingThing => ({
  places: [[lng, lat]],
  draw(start, [ground], buried) {
    const own = chance(lng, lat)
    const { stone, stoneToo } = paints[look]
    boulder(start([lng, lat], ground), across, high, own * Math.PI, own > 0.6 ? stoneToo : stone, buried ? -0.25 : 0)
  },
})

/** Timbers laid round a bed on a slope, and the lighter boards across it. */
function timberBedThing({ outline, boards }: (typeof gardens.timberBeds)[number], look: Look): StandingThing {
  const sides = outline.map((from, i) => [from, outline[(i + 1) % outline.length]] as const)
  const parts = [
    ...sides.map((ends) => ({ ends, wide: 0.22, high: 0.2, colour: paints[look].timber })),
    ...(look === 'real' ? boards.map((ends) => ({ ends, wide: 0.06, high: 0.1, colour: paints.real.board })) : []),
  ]
  return {
    places: parts.flatMap(({ ends }) => ends),
    draw(start, grounds, buried) {
      parts.forEach(({ ends: [from, to], wide, high, colour }, i) => {
        const [near, far] = [grounds[2 * i], grounds[2 * i + 1]]
        const deep = high + (buried ? 0.3 : 0)
        bar(start(from, near), [0, 0, high], [...eastNorth(from, to), far - near + high], wide, deep, colour)
      })
    },
  }
}

/** A solid with a level top, its corners in order round it. None may turn inwards as seen from their middle. */
function block(
  add: Piece,
  corners: readonly (readonly [number, number])[],
  top: number,
  foot: number,
  colour: RGB,
  side = colour,
) {
  const middle = [0, 1].map((axis) => corners.reduce((sum, corner) => sum + corner[axis], 0) / corners.length)
  corners.forEach(([x, y], i) => {
    const [u, v] = corners[(i + 1) % corners.length]
    for (const [east, north] of [middle, [x, y], [u, v]]) add(east, north, top, colour, 1)
    slab(
      add,
      [
        [x, y, foot],
        [u, v, foot],
        [u, v, top],
        [x, y, top],
      ] as Vector[],
      side,
    )
  })
}

const raisedBedThing = ({ outline, high, edge }: (typeof gardens.raisedBeds)[number], look: Look): StandingThing => ({
  places: [outline[0]],
  draw(start, [ground], buried) {
    const add = start(outline[0], ground)
    const paint = paints[look]
    const corners = outline.map((corner) => eastNorth(outline[0], corner))
    const foot = buried ? -DOWN : 0
    block(add, corners, high - 0.06, foot, paint.soil, edge ? paint.edge : paint.block)
    corners.forEach(([x, y], i) => {
      const [u, v] = corners[(i + 1) % corners.length]
      bar(add, [x, y, high], [u, v, high], edge ? 0.08 : 0.3, 0.12, edge ? paint.edge : paint.cap)
    })
  },
})

/** Boards with gaps between them, `high` metres tall. A plain wall in the simple look. */
const screenThing = ({ line, high }: (typeof gardens.screens)[number], look: Look): StandingThing => ({
  places: line,
  draw(start, grounds, buried) {
    const [colour, count] = [paints[look].timber, look === 'real' ? 7 : 1]
    const each = high / count
    const tall = look === 'real' ? each * 0.68 : each
    line.forEach((from, i) => {
      const add = start(from, grounds[i])
      const deep = buried ? 0.3 : 0
      if (look === 'real') bar(add, [-0.05, 0, high - 0.02], [0.05, 0, high - 0.02], 0.1, high - 0.02 + deep, colour)
      if (i === line.length - 1) return
      const [east, north] = eastNorth(from, line[i + 1])
      const climb = grounds[i + 1] - grounds[i]
      for (let board = 0; board < count; board++) {
        const top = high - board * each
        const foot = board === count - 1 ? deep : 0
        bar(add, [0, 0, top], [east, north, climb + top], 0.05, tall + foot, colour)
      }
    })
  },
})

/** Plain walls under a low gable that runs the long way. */
const shedThing = (
  { at, toward, length, width, eave, ridge }: (typeof gardens.sheds)[number],
  look: Look,
): StandingThing => ({
  places: [at],
  draw(start, [ground], buried) {
    const add = start(at, ground)
    const to = placed(toward)
    const { siding, roof } = paints[look]
    const foot = buried ? -DOWN : 0
    const over = 0.2
    const [far, out] = [length / 2, width / 2]
    const slope = (ridge - eave) / out
    const [end, side] = [far - over, out - over]
    const under = (right: number) => ridge - Math.abs(right) * slope - 0.06
    for (const ahead of [-end, end]) {
      slab(
        add,
        [to(ahead, -side, foot), to(ahead, side, foot), to(ahead, side, under(side)), to(ahead, -side, under(side))],
        siding,
      )
      slab(
        add,
        [to(ahead, -side, under(side)), to(ahead, side, under(side)), to(ahead, 0, under(0)), to(ahead, 0, under(0))],
        siding,
      )
    }
    for (const sign of [-1, 1]) {
      const right = sign * side
      slab(
        add,
        [to(-end, right, foot), to(end, right, foot), to(end, right, under(side)), to(-end, right, under(side))],
        siding,
      )
      slab(add, [to(-far, 0, ridge), to(far, 0, ridge), to(far, sign * out, eave), to(-far, sign * out, eave)], roof)
    }
  },
})

/** Four log posts with beams along both sides, and shorter and shorter logs up to a peak at the end ahead. */
const logFrameThing = (
  { at, toward, length, width, eave, ridge }: (typeof gardens.logFrames)[number],
  look: Look,
): StandingThing => ({
  places: [at],
  draw(start, [ground], buried) {
    const add = start(at, ground)
    const to = placed(toward)
    const { log } = paints[look]
    const [far, out] = [length / 2, width / 2 - 0.25]
    for (const right of [-out, out]) {
      for (const ahead of [-far + 0.2, far - 0.2])
        bar(add, to(ahead - 0.18, right, eave), to(ahead + 0.18, right, eave), 0.36, eave + (buried ? DOWN : 0), log)
      bar(add, to(-far, right, eave + 0.3), to(far, right, eave + 0.3), 0.3, 0.3, log)
    }
    const logs = 6
    const each = (ridge - eave) / logs
    for (let i = 0; i < logs; i++) {
      const half = (width / 2) * (1 - i / logs)
      const up = eave + (i + 1) * each
      bar(add, to(far - 0.2, -half, up), to(far - 0.2, half, up), 0.3, each, log)
    }
  },
})

const PAVED: Record<Look, RGB> = { simple: [206, 203, 196], real: [138, 144, 150] }
/** Metres that the terrace is over the path west of it, and up one of its steps. */
const OVER = 0.05
const STEP = 0.15
/** The steps are on a circle round here, metres back from the pavilion's middle. */
const [BACK, REACH, TREAD] = [-4.16, 10.96, 0.44]

/** A level floor with two round steps down on the far side, and a triangle of river stones on the left and right. */
export const terraceThing = ({ at, toward }: (typeof gardens.terraces)[number], look: Look): StandingThing => {
  const to = placed(toward)
  const flat = (ahead: number, right: number) => to(ahead, right, 0).slice(0, 2) as [number, number]
  // Beside the path that goes past it on the near side.
  const [east, north] = flat(-5.8, 0)
  const cos = Math.cos((at[1] * Math.PI) / 180)
  const beside: XY = [at[0] + east / (METRE_LAT * cos), at[1] + north / METRE_LAT]
  const parts = 16
  const round = (reach: number, right: number) => {
    const most = Math.asin(right / reach)
    return Array.from({ length: parts + 1 }, (_, i) => {
      const turn = most * ((2 * i) / parts - 1)
      return flat(BACK + reach * Math.cos(turn), reach * Math.sin(turn))
    })
  }
  return {
    places: [beside],
    draw(start, [ground], buried) {
      const add = start(at, ground)
      const foot = buried ? -DOWN : -2 * STEP
      const body = (step: number, right: number) => [
        flat(-5.4, -2.9),
        flat(2.5, -4.9),
        ...round(REACH - (2 - step) * TREAD, right),
        flat(2.5, 4.9),
        flat(-5.4, 2.9),
      ]
      for (const step of [2, 1, 0]) {
        const top = OVER - step * STEP
        block(add, body(step, 5.2 + step * 0.25), top, foot, step ? CONCRETE : PAVED[look], CONCRETE)
      }
      for (const sign of [-1, 1]) {
        const corners = (
          [
            [-5.4, 2.9],
            [-0.9, 6.9],
            [2.5, 4.9],
          ] as const
        ).map(([ahead, right]) => flat(ahead, sign * right))
        block(add, corners, OVER - 0.03, foot, paints[look].stoneToo, CONCRETE)
        corners.forEach(([x, y], i) => {
          const [u, v] = corners[(i + 1) % 3]
          bar(add, [x, y, OVER + 0.06], [u, v, OVER + 0.06], 0.18, OVER + 0.06 - foot, CONCRETE)
        })
        if (look === 'simple') continue
        // River stones, drawn as a few of the larger ones.
        for (let i = 0; i < 46; i++) {
          const [a, b] = [chance(at[0] + i, at[1] + sign), chance(at[0] - sign, at[1] + i)]
          const [p, q] = a + b > 0.96 ? [0.96 - a * 0.96, 0.96 - b * 0.96] : [a, b]
          if (p < 0.05 || q < 0.05 || p + q > 0.94) continue
          const [x, y] = [0, 1].map(
            (axis) =>
              corners[0][axis] + (corners[1][axis] - corners[0][axis]) * p + (corners[2][axis] - corners[0][axis]) * q,
          )
          const size = 0.28 + 0.22 * chance(p, q)
          const add2: Piece = (e, n, up, colour, light) => add(e + x, n + y, up + OVER - 0.05, colour, light)
          boulder(
            add2,
            size,
            size * 0.6,
            a * Math.PI,
            i % 3 ? paints.real.stone : i % 2 ? paints.real.stoneToo : [170, 128, 100],
            0,
          )
        }
      }
    },
  }
}

/** All of it, or what was there in a past year. The boulders are only in the real look. */
export function gardenThings(look: Look, year = Infinity): StandingThing[] {
  const then = <T extends Dated>(list: readonly T[]) => list.filter(({ since }) => since <= year)
  return [
    ...then(gardens.walls).map(({ runs }) => wallThing(runs, look)),
    ...(look === 'real' && gardens.stonesSince <= year ? gardens.stones.map((stone) => stoneThing(stone, look)) : []),
    ...then(gardens.timberBeds).map((bed) => timberBedThing(bed, look)),
    ...then(gardens.raisedBeds).map((bed) => raisedBedThing(bed, look)),
    ...then(gardens.screens).map((screen) => screenThing(screen, look)),
    ...then(gardens.sheds).map((shed) => shedThing(shed, look)),
    ...then(gardens.logFrames).map((frame) => logFrameThing(frame, look)),
    ...then(gardens.terraces).map((terrace) => terraceThing(terrace, look)),
  ]
}
