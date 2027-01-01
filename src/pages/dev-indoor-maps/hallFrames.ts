/**
 * What stands in the campus's tall halls, as triangles: columns, beams, rails, walls and glass from `indoor-halls.json`.
 *
 * Each hall has axes of its own: `t` metres along it, `u` across and `h` above Floor 1. Pure geometry, with no colours,
 * map or graphics card. `hallMesh.ts` draws the result.
 */
import { pointInRing } from '@/lib/geo/pointInRing'
import { gateFaces, type FoldingGate } from '@/lib/foldingGate/foldingGate'
import { lockerFaces, type LockerBank } from '@/lib/lockers/lockers'
import { rackFaces, type Rack } from '@/lib/shelving/shelving'
import type { Stand } from '@/lib/standing'
import { signFaces, type SignPart } from './signs/signFaces'

export type Point = [t: number, u: number, h: number]
/** A lecture theatre as the flat floor of the plan, with its steps, with the seats on those, or with their writing tablets folded out. */
export type Theatre = 'flat' | 'steps' | 'seats' | 'tablets'
type XY = [number, number]

interface Common {
  what: string
  /** `false` keeps a part's measurements and takes it out of every view (`shownParts`). */
  shown?: boolean
  material: string
  /** The same again at the other side of the hall. */
  mirror?: boolean
  /** The same again at each of these places along the hall. */
  at?: number[]
  /** The floors that show it. Without it, all of the hall's. */
  floors?: string[]
  /**
   * The same for the walk through the rooms, where a hall shows whole from each of its storeys (`walk/halls.ts`). Empty
   * where another part has all of it.
   */
  walk?: string[]
  /** For glass: how much of what is behind it is covered, from 0 to 1. */
  clear?: number
  /** A door that is drawn shut: in the walk through the rooms one goes through it. */
  door?: boolean
  /** The way into the hall, for what stands at one end of it. */
  inward?: number[]
  /**
   * The same on every seat of the hall's `seats`, or on the last in each row. In metres ahead, to the side where the
   * degrees of the row grow, and up from its foot.
   */
  seat?: 'each' | 'end'
  source: string
  sure: 'high' | 'medium' | 'low'
}
export type HallPart = Common &
  (
    | { shape: 'beam'; size: number[]; lines: number[][][] }
    /** From and to along, across and up. */
    | { shape: 'box'; boxes: number[][] }
    /**
     * Blocks between two arcs round the hall's origin: from and to in metres from it, in degrees from along towards
     * across, and up. `wall` is for what hangs on the outer wall and is cut low with it.
     */
    | { shape: 'arc'; pieces: number[][]; wall?: boolean }
    /** Flat shapes seen from inside the hall only, so a near wall never hides the floor. */
    | { shape: 'wall'; line: number[][]; from: number; to: number }
    /** `paint` is the colour of the drawing's own wall there: the walk through the rooms has it up to the ceiling. */
    | { shape: 'face'; faces: number[][][]; paint?: boolean }
    /** A design of `signs/`, which the Signs page edits. `paints` has a material for each of its colours. */
    | ({ shape: 'sign' } & SignPart<string>)
    /** The floor's own covering, from and to along and across. */
    | { shape: 'floor'; areas: number[][]; height: number }
    /**
     * The drawing's own walls round this area, carried up to a height. In the walk they go up to what is over them.
     * Where the storey over them stands back, that would be the roof, so within `ends` (from and to along and across,
     * and a height) they end there.
     */
    | { shape: 'raise'; area: number[]; to: number; ends?: number[] }
    /**
     * A simple figure on its own axes: metres ahead, to its left and up from `place`, with `facing` the way it looks.
     * Each limb is a line of points with its width and depth there. `pairs` are the same on its right side too.
     */
    | { shape: 'figure'; place: number[]; facing: number[]; sides?: number; limbs: number[][][]; pairs?: number[][][] }
    /** Rows of lockers (docs/lockers.md), along and across for the plan. `material` is for their doors. */
    | { shape: 'lockers'; banks: LockerBank[]; case: string; latch: string }
    /** Storage racks (docs/shelving.md), the same way. `material` is for posts and beams, `deck` for the shelves. */
    | { shape: 'racks'; racks: Rack[]; deck?: string }
    /**
     * Folding gates (docs/folding-gate.md), along and across for the plan and `foot` over Floor 1. `material` is for posts
     * and rails, and `pane` for the panels, which `clear` is for. Their hall has nothing else: the map draws it anew as
     * they move.
     */
    | { shape: 'gate'; gates: FoldingGate[]; pane: string }
  )
export interface Hall {
  id: string
  name: string
  origin: number[]
  /** The way `t` and `u` run in the drawing's x and z. */
  along: number[]
  across: number[]
  /** From and to along and across: where the map's middle has to be for the hall to stand at its full height. */
  extent: number[]
  /** A point inside, which the walls look at. */
  middle: number[]
  /** For each floor that shows it, how far the hall moves so that it stands on that floor's drawing. */
  floors: Record<string, number>
  /** Where its own floor is higher than the rest of the storey: how high it is there, over Floor 1. The map cuts it over that. */
  foot?: Record<string, number>
  /** For the walk through the rooms: a floor under those, from which it is seen up an open stair. */
  under?: string
  /** Materials of the drawing that this hall has its own of. */
  swaps?: { area: number[]; materials: Record<string, string> }[]
  /**
   * Railings of the drawing that are glass between posts. Along each line only the drawing's top rail and its pickets
   * at `posts` stay. Without `posts` all of it goes, for a hall that has the whole railing.
   */
  glassRails?: { floors: string[]; line: number[][]; posts?: number[][] }[]
  /**
   * A gallery inside a storey, for the walk through the rooms: the walls under it end at its height, and in `open` the
   * closed building has no wall over it.
   */
  gallery?: { height: number; areas: number[][]; open: number[] }
  /**
   * For the walk through the rooms: from and to along, across and up, where the closed building shows nothing. It has an
   * outside door there, in what is now the middle of the rooms.
   */
  clears?: number[][]
  /** The same within convex outlines, `from` one height `to` another, for a hall that no rectangle fits. */
  hollow?: { outline: number[][]; from: number; to: number }[]
  /** For the walk through the rooms: on these floors the walls that the drawing has within the outline go. */
  ownWalls?: { floors: string[]; outline: number[][] }
  /**
   * For the walk through the rooms: these floors, which have no part of the stair, are open to it within the outline. The
   * drawing's floor there is taken away with `open` in `plan-fixes.json`, and nothing fills the gap.
   */
  open?: { floors: string[]; outline: number[][] }
  /** What the hall covers, where the rectangles of `steps` and `swaps` would take in the stairs beside it. */
  outline?: number[][]
  /**
   * Rows of seats round the hall's origin, which they look at: metres from it, their height, from and to in degrees as
   * for an `arc`, and how many.
   */
  seats?: number[][]
  /** What of the lecture theatres has to show for this hall to. Without it, it always does. */
  shows?: Theatre[]
  /** For the map: low enough to stand whole from everywhere. */
  whole?: boolean
  /**
   * For the map: how high over Floor 1 it ever shows. A hall of many metres would stand between the viewer and the rooms
   * behind it, whose names show through. It is cut there from near and from far.
   */
  mapTop?: number
  /** Not on the map, where it would hide what is under it. */
  walkOnly?: boolean
  /** Steps of the drawing that stand higher: within `area`, what the drawing has at the first height is at the second. */
  steps?: { area: number[]; heights: number[][] }[]
  /**
   * A stair of the drawing whose steps are elsewhere. Within `area`, a corner of its steps that these floors draw at the
   * first number of a pair is at the second, along the hall and up, and between two pairs in proportion. Steps that end
   * at one place are drawn too many.
   */
  flights?: { floors: string[]; area: number[]; along: number[][]; up: number[][] }[]
  /** For the walk through the rooms: a board this high at the foot of the drawing's walls, along the hall's own floors. */
  skirting?: { material: string; height: number }
  parts: HallPart[]
}

/** The halls without the parts that are switched off. */
export const shownParts = (halls: readonly Hall[]): Hall[] =>
  halls.map((hall) => ({ ...hall, parts: hall.parts.filter(({ shown }) => shown !== false) }))

/** One flat face: its corners in order, and where they are on it in metres for the pattern. */
export interface Face {
  corners: Point[]
  place: XY[]
  material: string
  /** Out of what it belongs to, or into the hall for a wall. */
  normal: Point
  /** Which of the hall's `seatsOf` it belongs to. */
  seat?: number
  /** Drawn only from the side that `normal` points to. */
  oneSided: boolean
  /** The way into the hall from its side of it: this is cut low while the viewer is behind it. Zero for the middle. */
  inward: XY
  /** 1 for what is solid. */
  cover: number
  door?: boolean
  /** Of a folding gate. */
  gate?: boolean
}

const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const plus = (a: Point, b: Point, by = 1): Point => [a[0] + by * b[0], a[1] + by * b[1], a[2] + by * b[2]]
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const unit = (a: Point): Point => {
  const size = Math.hypot(...a) || 1
  return [a[0] / size, a[1] / size, a[2] / size]
}

/** The six faces round a straight piece from `a` to `b`: `wide` across it and `deep` in the plane that stands on it. */
export function beam(a: Point, b: Point, [wide, deep]: number[]) {
  const run = minus(b, a)
  const length = Math.hypot(...run)
  const way = unit(run)
  // A post has no level side of its own, so its width goes across the hall.
  const side = unit(Math.abs(way[2]) > 0.99 ? [0, 1, 0] : cross([0, 0, 1], way))
  const up = cross(way, side)
  const corner = (end: Point, s: number, d: number) => plus(plus(end, side, (s * wide) / 2), up, (d * deep) / 2)
  const faces: { corners: Point[]; place: XY[]; normal: Point }[] = []
  for (const [normal, s0, d0, s1, d1, size] of [
    [up, -1, 1, 1, 1, wide],
    [up.map((v) => -v) as Point, 1, -1, -1, -1, wide],
    [side, 1, 1, 1, -1, deep],
    [side.map((v) => -v) as Point, -1, -1, -1, 1, deep],
  ] as [Point, number, number, number, number, number][])
    faces.push({
      corners: [corner(a, s0, d0), corner(b, s0, d0), corner(b, s1, d1), corner(a, s1, d1)],
      place: [
        [0, 0],
        [length, 0],
        [length, size],
        [0, size],
      ],
      normal,
    })
  for (const [end, normal] of [
    [a, way.map((v) => -v) as Point],
    [b, way],
  ] as const)
    faces.push({
      corners: [corner(end, -1, -1), corner(end, 1, -1), corner(end, 1, 1), corner(end, -1, 1)],
      place: [
        [0, 0],
        [0, wide],
        [deep, wide],
        [deep, 0],
      ],
      normal,
    })
  return faces
}

/** A flat shape with the places of its corners: along it and up it, or as the hall runs if it is level. */
export function flat(corners: Point[], towards?: Point) {
  let normal = unit(cross(minus(corners[1], corners[0]), minus(corners[2], corners[0])))
  if (towards && dot(normal, minus(towards, corners[0])) < 0) normal = normal.map((v) => -v) as Point
  const level = Math.hypot(normal[0], normal[1])
  const place = corners.map(
    ([t, u, h]): XY => (level < 0.05 ? [t, u] : [(-t * normal[1] + u * normal[0]) / level, h / level]),
  )
  return { corners, place, normal }
}

/** The faces round a limb: `sides` along it, and one at each end. Its points are its middle, width and depth. */
export function limb(points: number[][], sides: number) {
  const middles = points.map(([a, b, h]): Point => [a, b, h])
  const count = points.length
  const whole = unit(minus(middles[count - 1], middles[0]))
  // One side for all of it, so that it never twists.
  const flank: Point = Math.abs(whole[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0]
  const rings = points.map(([, , , wide, deep], i) => {
    const way = unit(minus(middles[Math.min(i + 1, count - 1)], middles[Math.max(i - 1, 0)]))
    const up = unit(cross(way, flank))
    const side = cross(up, way)
    return Array.from({ length: sides }, (_, k) => {
      const turn = ((k + 0.5) / sides) * 2 * Math.PI
      return plus(plus(middles[i], side, (Math.cos(turn) * wide) / 2), up, (Math.sin(turn) * deep) / 2)
    })
  })
  const out: { corners: Point[]; normal: Point }[] = []
  const add = (corners: Point[], from: Point) => {
    let normal = unit(cross(minus(corners[1], corners[0]), minus(corners[2], corners[0])))
    if (dot(normal, minus(corners[0], from)) < 0) normal = normal.map((v) => -v) as Point
    out.push({ corners, normal })
  }
  for (let i = 1; i < count; i++) {
    const from = plus(middles[i - 1], minus(middles[i], middles[i - 1]), 0.5)
    for (let k = 0; k < sides; k++) {
      const next = (k + 1) % sides
      const [a, b, c, d] = [rings[i - 1][k], rings[i][k], rings[i][next], rings[i - 1][next]]
      add([a, b, c], from)
      add([a, c, d], from)
    }
  }
  add(rings[0], middles[1])
  add(rings[count - 1], middles[count - 2])
  return out
}

/** How much of an arc is one flat face, degrees. */
const PIECE = 3
/** Everything round a block between two arcs. A side without width has no face. */
export function arc([r0, r1, a0, a1, h0, h1]: number[]) {
  const faces: { corners: Point[]; normal: Point; out: Point; run: number }[] = []
  const at = (r: number, a: number, h: number): Point => [
    r * Math.cos((a * Math.PI) / 180),
    r * Math.sin((a * Math.PI) / 180),
    h,
  ]
  const count = Math.max(1, Math.ceil((a1 - a0) / PIECE - 0.01))
  for (let k = 0; k < count; k++) {
    const [a, b] = [k, k + 1].map((i) => a0 + ((a1 - a0) * i) / count)
    const out = at(1, (a + b) / 2, 0)
    const back = at(-1, (a + b) / 2, 0)
    const run = (r: number) => (r * (a - a0) * Math.PI) / 180
    if (r1 > r0)
      for (const [h, up] of [
        [h1, 1],
        [h0, -1],
      ])
        faces.push({
          corners: [at(r0, a, h), at(r1, a, h), at(r1, b, h), at(r0, b, h)],
          normal: [0, 0, up],
          out,
          run: 0,
        })
    if (h1 > h0)
      for (const [r, normal] of [
        [r1, out],
        [r0, back],
      ] as const)
        faces.push({
          corners: [at(r, a, h0), at(r, b, h0), at(r, b, h1), at(r, a, h1)],
          normal,
          out,
          run: run(r),
        })
  }
  if (r1 > r0 && h1 > h0)
    for (const [a, sign] of [
      [a0, -1],
      [a1, 1],
    ])
      faces.push({
        corners: [at(r0, a, h0), at(r1, a, h0), at(r1, a, h1), at(r0, a, h1)],
        normal: at(sign, a + 90, 0),
        out: at(1, a, 0),
        run: 0,
      })
  return faces.map(({ corners, normal, out, run }) => ({
    normal,
    out,
    corners,
    place: corners.map(([t, u, h]): XY => {
      if (normal[2]) return [t, u]
      const [a, b] = [corners[0], corners[1]]
      return [run + ((t - a[0]) * (b[0] - a[0]) + (u - a[1]) * (b[1] - a[1])) / Math.hypot(b[0] - a[0], b[1] - a[1]), h]
    }),
  }))
}

/** Where the seats of a hall stand, and the way that each looks. */
export function seatsOf({ seats = [] }: Pick<Hall, 'seats'>) {
  return seats.flatMap(([r, h, from, to, count]) =>
    Array.from({ length: count }, (_, i) => {
      const a = ((from + ((to - from) * (i + 0.5)) / count) * Math.PI) / 180
      const [ct, cu] = [Math.cos(a), Math.sin(a)]
      return { at: [r * ct, r * cu, h] as Point, ahead: [-ct, -cu] as XY, end: i === count - 1 }
    }),
  )
}

type Flat = { corners: Point[]; place: XY[]; normal: Point }
const onSeat = (
  { corners, place, normal }: Flat,
  { at, ahead: [ct, cu] }: ReturnType<typeof seatsOf>[number],
): Flat => {
  const turned = ([a, b, c]: Point): Point => [a * ct + b * cu, a * cu - b * ct, c]
  return { corners: corners.map((corner) => plus(at, turned(corner))), place, normal: turned(normal) }
}
const onSeats = (face: Flat, seats: ReturnType<typeof seatsOf>, ends: boolean) =>
  seats.flatMap((one, seat) => (ends && !one.end ? [] : [{ ...onSeat(face, one), seat }]))

const acrossAndUp = ({ corners, normal: [x, y, z] }: Flat) =>
  corners.map(([t, u, h]): XY => (Math.abs(z) > 0.5 ? [t, u] : [Math.abs(x) > Math.abs(y) ? u : t, h]))

/** The folding gates of a hall on one floor, in the hall's own metres. */
export const gatesOf = (hall: Hall, floor: string) =>
  hall.parts.flatMap((part) => (part.shape === 'gate' && (part.floors?.includes(floor) ?? true) ? part.gates : []))

/**
 * Every face of a hall on one floor, in the hall's own metres. `open` is how far its folding gates are: 0 for shut and 1
 * for folded away. The faces and their order stay the same.
 */
export function hallFaces(hall: Hall, floor: string, open = 0): Face[] {
  const out: Face[] = []
  const middle = hall.middle as Point
  const [[a, b], [c, d]] = [hall.along, hall.across]
  const front = a * d - b * c > 0 ? -1 : 1
  const seats = seatsOf(hall)
  for (const part of hall.parts) {
    if ((part.floors && !part.floors.includes(floor)) || part.shape === 'raise') continue
    for (const along of part.at ?? [0])
      for (const side of part.mirror ? [1, -1] : [1]) {
        const move = ([t, u, h]: number[]): Point => [t + along, side * u, h]
        const onPlan = <T extends Stand>(one: T): T => {
          const [a, b, toward] = [...one.line, one.toward].map(([t, u]) => move([t, u, 0]).slice(0, 2))
          return { ...one, line: [a, b], toward }
        }
        const add = (faces: (Flat & { seat?: number })[], oneSided = false, own?: string, cover = part.clear ?? 1) => {
          for (const face of part.seat ? faces.flatMap((one) => onSeats(one, seats, part.seat === 'end')) : faces) {
            const upright: XY = oneSided && Math.abs(face.normal[2]) < 0.5 ? [face.normal[0], face.normal[1]] : [0, 0]
            // A floor to walk on in the middle of the hall never goes.
            const inward: XY = part.inward ? (part.inward as XY) : part.mirror ? [0, -side] : upright
            const { material, door } = part
            const gate = part.shape === 'gate' && { gate: true }
            out.push({ ...face, material: own ?? material, oneSided, inward, cover, ...(door && { door }), ...gate })
          }
        }
        switch (part.shape) {
          case 'beam':
            for (const [a, b] of part.lines) add(beam(move(a), move(b), part.size))
            break
          case 'box':
            for (const [t0, t1, u0, u1, h0, h1] of part.boxes)
              add(
                beam(move([(t0 + t1) / 2, (u0 + u1) / 2, h0]), move([(t0 + t1) / 2, (u0 + u1) / 2, h1]), [
                  u1 - u0,
                  t1 - t0,
                ]).map((face) =>
                  // The grain of a slender post runs up it. Anything wider takes its pattern across and up, or its
                  // courses would lie on their side.
                  h1 - h0 > 6 * Math.max(t1 - t0, u1 - u0) ? face : { ...face, place: acrossAndUp(face) },
                ),
              )
            break
          case 'wall':
            for (const [i, end] of part.line.slice(1).entries()) {
              const [a, b] = [part.line[i], end]
              const { from, to } = part
              add(
                [
                  flat(
                    [
                      [...a, from],
                      [...b, from],
                      [...b, to],
                      [...a, to],
                    ].map(move),
                    middle,
                  ),
                ],
                true,
              )
            }
            break
          case 'face':
            for (const face of part.faces) add([flat(face.map(move), middle)], !part.clear)
            break
          case 'sign':
            for (const { corners, paint } of signFaces(part, front))
              add([flat(corners.map(move), middle)], false, paint)
            break
          case 'figure': {
            const [t, u, h] = part.place
            const [ct, cu] = unit([part.facing[0], part.facing[1], 0])
            const turned = ([a, b, c]: Point): Point => [a * ct - b * cu, a * cu + b * ct, c]
            const right = (part.pairs ?? []).map((points) => points.map(([a, b, ...rest]) => [a, -b, ...rest]))
            for (const points of [...part.limbs, ...(part.pairs ?? []), ...right])
              for (const { corners, normal } of limb(points, part.sides ?? 8)) {
                const [a, b, c] = turned(normal)
                const placed = corners.map((corner) => move(plus([t, u, h], turned(corner))))
                add([{ ...flat(placed), normal: [a, side * b, c] }])
              }
            break
          }
          case 'lockers': {
            const looks = { door: part.material, case: part.case, latch: part.latch }
            for (const bank of part.banks)
              for (const { corners, normal, part: piece } of lockerFaces(onPlan(bank)))
                add([flat(corners, plus(corners[0], normal))], false, looks[piece])
            break
          }
          case 'racks':
            for (const rack of part.racks)
              for (const { corners, normal, part: piece } of rackFaces(onPlan(rack)))
                add([flat(corners, plus(corners[0], normal))], false, piece === 'deck' ? part.deck : undefined)
            break
          case 'gate':
            for (const gate of part.gates) {
              const track = gate.track.map(([t, u]) => move([t, u, 0]))
              for (const { corners, normal, part: piece } of gateFaces({ ...gate, track }, open)) {
                const face = flat(corners, plus(corners[0], normal))
                if (piece === 'pane') add([face], false, part.pane)
                else add([face], false, undefined, 1)
              }
            }
            break
          case 'floor':
            for (const [t0, t1, u0, u1] of part.areas) {
              const h = part.height
              const corners = [
                [t0, u0, h],
                [t1, u0, h],
                [t1, u1, h],
                [t0, u1, h],
              ].map(move)
              add([flat(corners, [corners[0][0], corners[0][1], h + 1])], true)
            }
            break
          case 'arc':
            for (const piece of part.pieces)
              for (const { out: away, ...face } of arc(piece)) {
                add([face])
                if (part.wall) out.at(-1)!.inward = [-away[0], -away[1]]
              }
        }
      }
  }
  return out
}

/** From the drawing's plan to the hall's own axes, and back. */
export const toHall = ({ origin, along, across }: Hall, x: number, z: number): XY => {
  const [dx, dz] = [x - origin[0], z - origin[1]]
  return [dx * along[0] + dz * along[1], dx * across[0] + dz * across[1]]
}
export const fromHall = ({ origin, along, across }: Hall, t: number, u: number): XY => [
  origin[0] + t * along[0] + u * across[0],
  origin[1] + t * along[1] + u * across[1],
]
export const within = ([t0, t1, u0, u1]: number[], [t, u]: readonly number[], by = 0) =>
  t >= t0 - by && t <= t1 + by && u >= u0 - by && u <= u1 + by

/** What of the drawing a hall's `steps` and `swaps` are for. */
export const covers = (hall: Hall, area: number[], at: readonly [number, number]) =>
  within(area, at) && (!hall.outline || pointInRing(at[0], at[1], hall.outline))

/** Where `at` comes to between pairs of from and to, in the order of from. Before the first and past the last, there. */
export function between(pairs: readonly number[][], at: number) {
  const next = pairs.findIndex(([from]) => from >= at)
  if (next === 0) return pairs[0][1]
  if (next < 0) return pairs.at(-1)![1]
  const [[a, to], [b, end]] = [pairs[next - 1], pairs[next]]
  return to + ((at - a) / (b - a)) * (end - to)
}

/** How far a place on the plan is from a line of points. */
export function awayFrom(line: number[][], [t, u]: readonly number[]) {
  let least = Infinity
  for (const [i, [t1, u1]] of line.slice(1).entries()) {
    const [t0, u0] = line[i]
    const [dt, du] = [t1 - t0, u1 - u0]
    const share = Math.min(1, Math.max(0, ((t - t0) * dt + (u - u0) * du) / (dt * dt + du * du || 1)))
    least = Math.min(least, Math.hypot(t - t0 - share * dt, u - u0 - share * du))
  }
  return least
}

/**
 * Carries the drawing's cut walls on up to `to`. `walls` holds the upright sides, as pairs of ends in the hall's axes
 * with the height they were cut at. Only a side that looks into the area goes up, so the openings between them stay.
 */
export function raisedWalls(
  area: number[],
  to: number,
  walls: { a: XY; b: XY; top: number }[],
): Omit<Face, 'material'>[] {
  const out: Omit<Face, 'material'>[] = []
  for (const { a, b, top } of walls) {
    const run = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (run < 0.02 || top >= to) continue
    const side: XY = [-(b[1] - a[1]) / run, (b[0] - a[0]) / run]
    const middle: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    // Open floor on one side of it and the wall's own thickness on the other.
    const [left, right] = [0.12, -0.12].map((by) => within(area, [middle[0] + by * side[0], middle[1] + by * side[1]]))
    if (left === right) continue
    const sign = left ? 1 : -1
    const corners: Point[] = [
      [...a, top],
      [...b, top],
      [...b, to],
      [...a, to],
    ]
    out.push({
      ...flat(corners),
      normal: [sign * side[0], sign * side[1], 0],
      inward: [sign * side[0], sign * side[1]],
      oneSided: true,
      cover: 1,
    })
  }
  return out
}
