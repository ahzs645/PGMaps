/**
 * Works out `campus-grade.bin`: how low and how high the ground may be round the buildings (`groundGrade.ts`).
 *
 * Doors, terraces, steps and the flights outdoors each set the height they need. From there the limit rises or
 * falls at a gentle slope until it meets the surveyed ground. It stops at a drop bigger than `WALL`: that is a
 * retaining wall or a storey, not a gap to close.
 */
import type { Outline } from './campus'
import type { GroundHeight } from './campusGround'
import { doorSill, type DoorHeights, type WallDoor } from './exteriorDoors'
import { gradeGrid, likely, unpacked, type Grade } from './groundLimits'
import type { Frame, Venue } from './mapFloors'
import { hillCorners, hillHeight, terracePlace, underTerrace, yard as terraceYard } from './diningTerrace'
import { bayYard } from './loadingBay'
import { ramps, stairs, treads as treadsOf } from './outdoorPieces'
import { outsideFaces, toPlan, type OutsidePart } from './outside'
import { outsideGroups } from './outsideGroups'
import type { XY } from './walking'

/** A bank up to a terrace, and one down to a sill: metres of height for each metre. */
const FILL = 0.25
const CUT = 0.4
/** The most that a real bank climbs in half a metre. */
const BANKS = 0.5
/** Cells under a building past which ground raised on one side of it doesn't come out on the other. */
const THROUGH = 6
/** The biggest difference that is a gap between two surveys rather than a wall. */
const WALL = 1.7
/** The most that the ground is raised to a terrace or a step. */
const EDGE = 0.8
/** The ground stays this far under what stands on it, so the two never flicker. */
const UNDER = 0.05
/** Cells in from the outside of a building over which the ground stays under a deck beside it. */
const WALL_CELLS = 3
/** The most that a walk is brought down to the deck it meets, and that a lawn is. */
const FLUSH = 0.4
const LAWN_FLUSH = 0.8
/** A cell in a flight can have the next lower step in it. */
const STEP = 0.15
/** Cells that a walk's edge is smeared over in the survey. */
const SMEAR = 5
/** Past this far on the easy side of the survey a limit does nothing. */
const SPARE = 0.3

const { west, north, step, columns, rows, base } = gradeGrid
const CELLS = columns * rows
const cellOf = ([x, y]: XY) => Math.round(y) * columns + Math.round(x)
/** Column and row of a place, in cells. */
const cellAt = ([lng, lat]: readonly number[]): XY => [(lng - west) / step[0] - 0.5, (north - lat) / step[1] - 0.5]
/** At these corners of Buildings 10 and 03 the ground really climbs along the wall, so it isn't a walk that the survey saw. */
const CORNERS = [
  [-122.81443, 53.894245],
  [-122.812755, 53.8914],
].map(cellAt)
/** The south face of a wall by Building 03, west to east. The survey has a bank there. Metres over Floor 1 at its foot and head. */
const LAWN_WALL = {
  ends: [
    [-122.8136817, 53.8917091],
    [-122.8134856, 53.8917418],
  ].map(cellAt),
  foot: [2.5, 2.42],
  head: [3.86, 4.29],
}
/** The lawn beside the light well at the north end of 04, on the drawing's plan. The survey goes from it down into the well. */
const WELL_LAWN = {
  ends: [
    [-35.2, -71.77],
    [-33.85, -67.06],
  ] as const,
  heights: [4.8, 4.87],
  half: 1.9,
}
/** A place in the court between 04, 05, 08 and 09, and the corner of the slot under a bridge that leads out of it. */
const COURT = cellAt([-122.81385, 53.8933])
const SLOT = cellAt([-122.81362, 53.89332])

/** The survey on the grid. A cell without a reading takes the nearest one within 8 m. */
export function surveyed(ground: GroundHeight) {
  const heights = new Float32Array(CELLS).fill(NaN)
  let edge: number[] = []
  for (let j = 0, i = 0; j < rows; j++)
    for (let c = 0; c < columns; c++, i++) {
      const height = ground([west + (c + 0.5) * step[0], north - (j + 0.5) * step[1]])
      if (height === null) continue
      heights[i] = height
      edge.push(i)
    }
  const measured = Uint8Array.from(heights, (h) => Number(!Number.isNaN(h)))
  for (let ring = 0; ring < 16; ring++) {
    const next: number[] = []
    for (const i of edge)
      for (const j of [i % columns ? i - 1 : -1, (i + 1) % columns ? i + 1 : -1, i - columns, i + columns])
        if (j >= 0 && j < CELLS && Number.isNaN(heights[j])) {
          heights[j] = heights[i]
          next.push(j)
        }
    edge = next
  }
  return { heights, measured }
}

/** `campus-paved.bin`, unzipped: the measured height of the roads and walks on the grid, NaN off them. */
export const readPaving = (bytes: Uint8Array) =>
  Float32Array.from(unpacked(bytes), (height) => (height ? base + height / 100 : NaN))

/** Every cell in a triangle or beside its edge, with the height there. */
export function fill(
  corners: readonly (readonly [number, number, number])[],
  visit: (cell: number, height: number) => void,
) {
  const [[ax, ay, ah], [bx, by, bh], [cx, cy, ch]] = corners
  const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
  if (Math.abs(area) < 1e-6) return
  const range = (values: number[], last: number) => [
    Math.max(0, Math.ceil(Math.min(...values))),
    Math.min(last, Math.floor(Math.max(...values))),
  ]
  const [left, right] = range([ax, bx, cx], columns - 1)
  const [top, bottom] = range([ay, by, cy], rows - 1)
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++) {
      const v = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area
      const w = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area
      if (v < -1e-6 || w < -1e-6 || v + w > 1 + 1e-6) continue
      visit(y * columns + x, ah + v * (bh - ah) + w * (ch - ah))
    }
}

/** Ground this narrow, in cells each way, doesn't stand this far over the rest: it is under the edge of a raised walk. */
const NARROW = 2
const SPIKE = 2.5
/** Takes the limits of such cells down to what is round them. */
function noSpikes(low: Float32Array, high: Float32Array, heights: Float32Array) {
  const ground = low.map((h, i) => (Number.isFinite(h) ? h : heights[i]))
  const pass = (from: Float32Array, pick: (a: number, b: number) => number) => {
    const out = from.slice()
    for (const step of [1, columns]) {
      const now = out.slice()
      for (let i = NARROW * step; i < CELLS - NARROW * step; i++)
        for (let k = -NARROW; k <= NARROW; k++) {
          const near = now[i + k * step]
          if (!Number.isNaN(near)) out[i] = Number.isNaN(out[i]) ? near : pick(out[i], near)
        }
    }
    return out
  }
  const level = pass(pass(ground, Math.min), Math.max)
  level.forEach((h, i) => {
    if (Number.isFinite(low[i]) && low[i] - h > SPIKE) low[i] = high[i] = h
  })
}

/** What `prepare-exterior.py` paints the outdoor decks, the steps, and the slabs of rooms and roofs. */
const DECK = 0xd5dedf
const TREAD = 0xa9c3ce
const SLABS = new Set([0xaac3ce, 0xa4bbc9, 0xc6dbe1, 0xb6cfd9, 0xd5e5e7])
const FRAME = 0x305465
const LEAF = 0x4e8794
/** The most that a door is drawn over or under its floor in the model, to stand on the real ground. */
const LIFT = 0.8
/** These two are level with the ground in street photos, though the model has them this far over it at most. */
const LOWER: Record<string, number> = { '09-260': 3, '10-B500': 2 }
/** So is this door of the model itself, by the bike shelter of McCaffray Hall. It was given a mound of earth up to its sill. */
const LOWER_LEAF = { at: [47.78, 179.35], most: 1.5 }
/** The most cells between the cleared ground by a wall and the paving beside it, at a corner. */
const WEDGE = 4
/** The lawn beside a walk comes level with it over this many metres. */
const BESIDE = 1.5
/** The ground at a door is this far under its sill. */
const UNDER_SILL = 0.02
/** A door's leaf stands this much over its floor. */
const KICK = 0.2
/** The ground is raised this far to a way in. */
const REACH = 3

interface Shell {
  venue: Venue
  shell: Outline & { hidden?: number }
  frame: Pick<Frame, 'at'>
  /** Metres above the datum of the drawing's zero. */
  base: number
}

/**
 * The limits, with how far each door and each of the model's own leaves (`DoorHeights`) is from its drawn height.
 * `paving` is the measured height of the roads and walks, NaN off them (`readPaving`). They are drawn just so, and
 * the doors beside them come to them.
 */
export function buildGrade(
  shells: readonly Shell[],
  entrances: readonly WallDoor[],
  ground: GroundHeight,
  paving: Float32Array,
): Grade & { onGround: DoorHeights; repaved: Set<number> } {
  const survey = surveyed(ground)
  const drawnDoors = entrances.map((door) => ({ ...door, lift: 0 }))
  const { heights, measured } = survey
  /** The survey before the paving is laid over it. */
  const plain = heights.slice()
  paving.forEach((height, cell) => {
    if (Number.isNaN(height)) return
    heights[cell] = height
    measured[cell] = 1
  })
  const low = new Float32Array(CELLS).fill(-Infinity)
  const high = new Float32Array(CELLS).fill(Infinity)
  const sills = new Float32Array(CELLS).fill(-Infinity)
  const atLeast = (cell: number, height: number, most = WALL) => {
    if (height - heights[cell] < most) low[cell] = Math.max(low[cell], height)
  }
  const atMost = (cell: number, height: number, most = WALL) => {
    if (heights[cell] - height < most) high[cell] = Math.min(high[cell], height)
  }

  const inside = new Uint8Array(CELLS)
  const flat: { cell: number; height: number; slab: boolean }[] = []
  const panes: { ends: [XY, XY]; height: number; most: number }[] = []
  /** The model's own doors, with the floor's height. */
  const leaves: { ends: [XY, XY]; height: number; at: number[]; floor: number }[] = []
  /** Walls a storey high, from their foot. */
  const walls: { ends: [XY, XY]; height: number }[] = []
  /** The outside walls that end a little under Floor 1. */
  const feet: { ends: [XY, XY]; height: number }[] = []
  for (const { venue, shell, frame, base: zero } of shells) {
    const { positions: p, colors, indices, hidden = 0 } = shell
    for (let i = hidden; i < indices.length; i += 3) {
      const k = [0, 1, 2].map((c) => 3 * indices[i + c])
      const colour = (colors[k[0]] << 16) | (colors[k[0] + 1] << 8) | colors[k[0] + 2]
      const ups = k.map((v) => p[v + 1])
      const [least, most] = [Math.min(...ups), Math.max(...ups)]
      if (most - least > 0.5) {
        const ends = [...new Map(k.map((v) => [`${p[v]},${p[v + 2]}`, cellAt(frame.at(p[v], p[v + 2]))])).values()] as [
          XY,
          XY,
        ]
        const face = { ends, height: zero + least }
        if (ends.length === 2 && colour === FRAME) panes.push({ ...face, most: most - least > 1.8 ? 0.3 : 1 })
        if (ends.length === 2 && colour === LEAF && most - least > 1.5)
          leaves.push({
            ends,
            height: face.height - KICK,
            floor: Math.round((least - KICK) * 100) / 100,
            at: [0, 2].flatMap((axis) => {
              const along = k.map((v) => p[v + axis])
              return [Math.min(...along), Math.max(...along)]
            }),
          })
        if (ends.length === 2 && most - least > 2.5) walls.push(face)
        // Those from zero itself are drawn on down into the ground (`shellVertices`).
        if (ends.length === 2 && venue === 'main' && least < 0 && least > -1 && most > -0.1) feet.push(face)
      }
      if (most - least > 0.01) continue
      const slab = SLABS.has(colour)
      if (!slab && colour !== DECK && colour !== TREAD) continue
      const corners = k.map((v) => [...cellAt(frame.at(p[v], p[v + 2])), zero + most] as [number, number, number])
      fill(corners, (cell, height) => {
        if (slab) inside[cell] = 1
        flat.push({ cell, height, slab })
      })
    }
  }
  /** An oblong on the plan from `a` to `b`, `half` metres either side, with a height at each end. */
  const strip = (a: XY, b: XY, half: number, from: number, to: number, visit: (cell: number, h: number) => void) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    const [x, y] = [((b[1] - a[1]) / length) * half * 2, (-(b[0] - a[0]) / length) * half * 2]
    const [p, q, r, s] = [
      [a[0] + x, a[1] + y, from],
      [a[0] - x, a[1] - y, from],
      [b[0] - x, b[1] - y, to],
      [b[0] + x, b[1] + y, to],
    ] as [number, number, number][]
    fill([p, q, r], visit)
    fill([p, r, s], visit)
  }
  const outOf =
    ({ venue, at, out }: WallDoor) =>
    (metres: number) =>
      cellAt(shells.find((s) => s.venue === venue)!.frame.at(at[0] + out[0] * metres, at[1] + out[1] * metres))
  /** The side of a face without rooms, as a way to go so many metres out from its middle. */
  const outward = ([a, b]: [XY, XY]) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (length < 0.5) return undefined
    const away: XY = [(b[1] - a[1]) / length, (a[0] - b[0]) / length]
    for (const side of [2, -2]) {
      const out = (metres: number): XY => [
        (a[0] + b[0]) / 2 + away[0] * side * metres,
        (a[1] + b[1]) / 2 + away[1] * side * metres,
      ]
      const cell = cellOf(out(1.5))
      if (!inside[cell] && !Number.isNaN(heights[cell])) return { out, half: length / 4 }
    }
    return undefined
  }

  const { frame: main, base: floor1 } = shells.find(({ venue }) => venue === 'main')!
  /** Every cell under these parts of a group in `outside/`, with the part's height there. */
  const underParts = (
    id: string,
    own: (part: OutsidePart) => boolean,
    visit: (cell: number, height: number) => void,
  ) => {
    for (const group of outsideGroups.filter((one) => one.id === id))
      for (const { corners } of group.parts.filter(own).flatMap((part) => outsideFaces(part, 'simple'))) {
        // Not the upright side of a step.
        const [p, q, s] = corners
        if (Math.abs((q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0])) < 0.01) continue
        const [a, b, c, d] = corners.map(
          ([t, u, h]) => [...cellAt(main.at(...toPlan(group, [t, u]))), floor1 + h] as [number, number, number],
        )
        for (const three of [[a, b, c], ...(d ? [[a, c, d]] : [])]) fill(three, visit)
      }
  }
  // The survey saw a raised walk or a roof where the storey under it is open. The ground there is that in front.
  const covered = new Map<number, number>()
  // The survey is a smooth surface, so a walk's edge reaches past the walk.
  const cover = (cell: number, height: number) => {
    for (let row = -SMEAR; row <= SMEAR; row++)
      for (let column = -SMEAR; column <= SMEAR; column++) {
        const near = cell + row * columns + column
        covered.set(near, Math.max(covered.get(near) ?? 0, height))
      }
  }
  for (const { cell, height } of flat) cover(cell, height)
  // The decks that `outside/` draws in the place of the model's own.
  for (const id of new Set(outsideGroups.map((group) => group.id)))
    underParts(id, (part) => part.look === 'deck' || ('roof' in part && part.roof?.look === 'deck'), cover)
  const beneath = new Map<number, number>()
  const clear = (out: (metres: number) => XY, half: number, foot: number, reach: number, roofed: boolean) => {
    const over = (metres: number) => heights[cellOf(out(metres))] - foot
    let far = 1.5
    while (far <= reach && !(Math.abs(over(far)) < 1)) far += 0.5
    if (far > reach || !(Math.max(over(0.5), over(1), over(1.5)) > 1)) return
    const open = Math.min(foot - UNDER, foot + over(far))
    strip(out(-0.5), out(far), half, open, open, (cell) => {
      if (!roofed || (covered.get(cell) ?? 0) > open + 2)
        beneath.set(cell, Math.min(open, beneath.get(cell) ?? Infinity))
    })
  }
  for (const { ends, height } of walls) {
    const face = outward(ends)
    if (face && CORNERS.every(([x, y]) => Math.hypot(face.out(0)[0] - x, face.out(0)[1] - y) > 12))
      clear(face.out, face.half + 1.5, height, 8, true)
  }
  for (const door of drawnDoors) clear(outOf(door), door.width / 2 + 1, doorSill(door), 6, false)
  // Not a way in on the storey above.
  for (const door of drawnDoors) {
    const [out, sill] = [outOf(door), doorSill(door)]
    strip(out(-1), out(3), door.width / 2 + 1, sill, sill, (cell) => {
      if (Math.abs(heights[cell] - sill) < WALL && sill - (beneath.get(cell) ?? sill) > 1) beneath.delete(cell)
    })
  }
  // Straight out from two walls leaves a wedge at the corner between them, where the roof's edge stood as a lump of earth.
  for (const [cell, height] of [...beneath])
    for (const by of [1, -1, columns, -columns]) {
      const wedge: number[] = []
      let next = cell + by
      while (wedge.length < WEDGE && !inside[next] && !beneath.has(next) && Number.isNaN(paving[next])) {
        wedge.push(next)
        next += by
      }
      if (!(Math.abs(paving[next] - height) < 0.5)) continue
      for (const own of wedge)
        if ((covered.get(own) ?? 0) > height + 2 && heights[own] > height + 0.5) beneath.set(own, height)
    }
  for (const [cell, height] of beneath) {
    if (!(heights[cell] > height)) continue
    heights[cell] = height
    high[cell] = height
  }

  // So is the ground in front of the loading docks, where the survey climbs to the canopy over it.
  const yard = bayYard()
  const [front, dock] = [yard.from, yard.to].map(([x, z]) => cellAt(main.at(x, z)))
  const apron = heights[cellOf(front)]
  const underCanopy = new Set<number>()
  strip(front, dock, yard.half, apron, apron, (cell, height) => {
    underCanopy.add(cell)
    if (heights[cell] > height) heights[cell] = height
    // Behind the wall too, where the survey has nothing and the map's own ground is higher.
    high[cell] = height
  })

  // The court between the buildings is level up to its walls. The survey has a bank along them.
  const built = new Uint8Array(CELLS)
  for (const { cell } of flat) built[cell] = 1
  const court = new Set([cellOf(COURT)])
  for (const cell of court)
    for (const near of [cell - 1, cell + 1, cell - columns, cell + columns])
      if (!built[near] && !(near % columns > SLOT[0] && near / columns < SLOT[1])) court.add(near)
  const level = [...court].map((cell) => heights[cell]).sort((a, b) => a - b)[court.size >> 1]
  for (const cell of [...court])
    for (let row = -2; row <= 2; row++)
      for (let column = -2; column <= 2; column++) court.add(cell + row * columns + column)
  for (const cell of court) if (heights[cell] > level) heights[cell] = high[cell] = level

  // `layPaving` too starts from the ground there, not from the walk or roof that the survey saw. Else a bank of grass
  // stood up beside the paving under it.
  high.forEach((height, cell) => {
    if (plain[cell] > height) plain[cell] = height
  })

  const terraces = new Map<number, number[]>()
  for (const { cell, height, slab } of flat) if (!slab) terraces.set(cell, [...(terraces.get(cell) ?? []), height])
  const onTerrace = (cell: number, height: number) => terraces.get(cell)?.some((deck) => Math.abs(deck - height) < 1)
  /** How far the ground in front of a way in is over its height, on the paving if there is any. A terrace of the
   * model there is what is walked on, unless the paving covers it. */
  const liftOf = (out: (metres: number) => XY, height: number, most = LIFT) => {
    for (const on of [paving, heights])
      for (let metres = 0.5; metres <= 3.5; metres += 0.25) {
        const cell = cellOf(out(metres))
        const off = on[cell] - height
        if (Number.isNaN(paving[cell]) && onTerrace(cell, height)) return 0
        if (Number.isNaN(off) || inside[cell] || (on === heights && (metres < 1.5 || !measured[cell]))) continue
        return Math.abs(off) <= most ? Math.round(off * 100) / 100 : 0
      }
    return 0
  }
  const onGround: DoorHeights = { doors: {}, leaves: [] }
  const doors = drawnDoors.map((drawn) => {
    const door = { ...drawn }
    // The Sport Centre's main way in is over a bridge, which already meets the ground. The link's is on the upper
    // plaza, which `door-looks.json` lifts it to.
    if (door.id !== '14-2' && door.id !== '08-260') door.lift = liftOf(outOf(door), doorSill(door), LOWER[door.id])
    if (door.lift) onGround.doors[door.id] = door.lift
    return door
  })

  // The highest surface over a cell is the one seen.
  const top = new Map<number, number>()
  for (const { cell, height } of flat) if (!inside[cell]) top.set(cell, Math.max(top.get(cell) ?? -Infinity, height))
  for (const [cell, height] of top) {
    atMost(cell, height - UNDER)
    atLeast(cell, height - UNDER, EDGE)
  }

  /** A sill wins over what else asks something of the ground there. */
  const meet = (cell: number, height: number) => {
    if (height - heights[cell] < REACH && heights[cell] - height < WALL) sills[cell] = high[cell] = height
  }

  /** The cells under a deck or a flight, or at a sill: those keep their own limits beside a walk. */
  const stands = new Uint8Array(CELLS)
  for (const cell of top.keys()) stands[cell] = 1
  // The Agora's round steps and the library's low roofs in `outside/` are in the place of the model's own, and lower.
  const slope = (part: OutsidePart) =>
    part.look === 'roof-slope' || ('roof' in part && part.roof?.look === 'roof-slope')
  // The smooth ground would cover the Library's lower landing and the foot of its planter.
  const lowerCourt = ({ what }: OutsidePart) => /^(Steps|Low steps|Landing between|Raised|Ledge|Paving)/.test(what)
  const lower = [
    ['07-great-stair', ({ shape }: OutsidePart) => shape === 'round'],
    ['05-east-wing', slope],
    ['07-north-court', slope],
    ['05-court-stair', lowerCourt],
    ['07-terrace', lowerCourt],
  ] as const
  for (const [id, own] of lower)
    underParts(id, own, (cell, height) => {
      const under = height - UNDER - STEP
      high[cell] = Math.min(high[cell], under)
      low[cell] = Math.min(low[cell], under)
      stands[cell] = 1
    })
  const landings: XY[] = []
  const treads: (() => void)[] = []
  const atSteps = (cell: number, height: number) => {
    if (sills[cell] > height) sills[cell] = high[cell] = height
  }
  for (const flight of [...stairs, ...ramps]) {
    // Those have the ground cut for them at the end.
    if (flight.low !== undefined) continue
    const [foot, head] = [cellAt(flight.foot), cellAt(flight.head)]
    const run = Math.hypot(head[0] - foot[0], head[1] - foot[1])
    /** So many metres on from a place, the way the flight goes up. */
    const on = (from: XY, metres: number): XY => [
      from[0] + ((head[0] - foot[0]) / run) * metres * 2,
      from[1] + ((head[1] - foot[1]) / run) * metres * 2,
    ]
    const steps = 'steps' in flight ? Number(flight.steps) : 0
    // The survey spreads a flight over a few metres, so its foot is read a little before it.
    const start = heights[cellOf(on(foot, steps ? -1.5 : 0))]
    if (Number.isNaN(start)) continue
    const half = flight.width / 2 + 0.3
    const door = doors.find((d) => {
      const [x, y] = outOf(d)(0)
      return Math.hypot(x - head[0], y - head[1]) < 4
    })
    const beyond = paving[cellOf(on(head, 1))]
    const end = door
      ? doorSill(door)
      : Number.isNaN(beyond) || flight.rise
        ? start + (flight.rise ?? 0.15 * steps)
        : beyond
    // A little wider, as the drawn ground is coarser than these cells.
    const [landing] = 'landing' in flight ? [flight.landing as (typeof stairs)[number]['landing']].flat() : []
    const level = start + ((end - start) * (landing?.after ?? 0)) / (steps || 1) - UNDER
    const [first, second] = landing
      ? [on(foot, (landing.from * run) / 2), on(foot, (landing.to * run) / 2)]
      : [foot, foot]
    if (landing) {
      strip(foot, first, flight.width / 2 + 0.7, start - UNDER, level, atMost)
      strip(first, second, flight.width / 2 + 0.7, level, level, atMost)
    }
    strip(second, head, flight.width / 2 + 0.7, landing ? level : start - UNDER, end - UNDER, atMost)
    strip(on(foot, -1), on(foot, 0.2), half, start, start, meet)
    // Steps up to a porch have no ground to meet at their head.
    if (door || Math.abs(heights[cellOf(on(head, 1.5))] - end) < EDGE) strip(head, on(head, 1.5), half, end, end, meet)
    else {
      // Nor may the ground come up behind it or indoors beside it. The drawn ground is over a metre a cell.
      const under = (cell: number, height: number) => {
        if (!(heights[cell] - height >= WALL)) high[cell] = Math.min(high[cell], height)
      }
      strip(head, on(head, 2.5), half, end - UNDER, end - UNDER, under)
      const indoors = (cell: number, height: number) => {
        if (Number.isNaN(heights[cell])) under(cell, height)
      }
      strip(foot, head, half + 2.5, start - UNDER, end - UNDER, indoors)
      strip(head, on(head, 2.5), half + 2.5, end - UNDER, end - UNDER, indoors)
    }
    strip(on(foot, -0.5), on(head, 0.5), half + 0.7, 0, 0, (cell) => (stands[cell] = 1))
    landings.push(head)
    if (!landing) treads.push(() => strip(foot, on(head, -0.2), half + 0.2, start - UNDER, end - UNDER, atSteps))
  }
  // The level ground at one flight's end stays off the steps of the next.
  for (const tread of treads) tread()

  for (const door of doors) {
    if (door.id === '14-2') continue
    const out = outOf(door)
    if (landings.some(([x, y]) => Math.hypot(x - out(0)[0], y - out(0)[1]) < 4)) continue
    const sill = doorSill(door) - UNDER_SILL
    strip(out(-1), out(1.5), door.width / 2 + 0.6, sill, sill, (cell, height) => {
      if (door.lift) sills[cell] = high[cell] = height
      else meet(cell, height)
    })
  }

  // The other doors of the model, but for those onto a terrace.
  for (const { ends, height: drawn, at, floor } of leaves) {
    const face = outward(ends)
    if (!face) continue
    const [x, z] = [(at[0] + at[1]) / 2, (at[2] + at[3]) / 2]
    const level = Math.hypot(x - LOWER_LEAF.at[0], z - LOWER_LEAF.at[1]) < 1
    const lift = liftOf(face.out, drawn, level ? LOWER_LEAF.most : LIFT)
    const height = drawn + lift
    // The ground covers the foot of the others.
    if (lift < 0 && !onGround.leaves.some((known) => known.at.every((v, k) => v === at[k])))
      onGround.leaves.push({ at, floor, lift, ...(level && { whole: true }) })
    if (landings.some(([x, y]) => Math.hypot(x - face.out(0)[0], y - face.out(0)[1]) < 8)) continue
    if (onTerrace(cellOf(face.out(1)), height)) continue
    strip(face.out(-0.5), face.out(1.5), face.half + 0.3, height - UNDER, height - UNDER, (cell, h) => {
      if (!Number.isFinite(sills[cell]) && !inside[cell]) meet(cell, h)
    })
  }

  // The two leaves of one door go together.
  for (const { at, floor } of leaves) {
    const same = onGround.leaves.filter(
      (known) => known.floor === floor && known.at.every((v, k) => Math.abs(v - at[k]) < 1.3),
    )
    if (same.length && !same.some((known) => known.at.every((v, k) => v === at[k])))
      onGround.leaves.push({ at, floor, lift: same[0].lift })
  }

  // Over the foot of the walls.
  for (const { ends, height } of feet) {
    const face = outward(ends)
    if (face)
      strip(face.out(-0.5), face.out(1), face.half + 0.2, height + UNDER, height + UNDER, (cell, h) => {
        if (!inside[cell]) atLeast(cell, h, EDGE)
      })
  }

  // Under the windows. Those down to a floor that is under the real ground lose their foot in it rather.
  for (const { ends, height, most } of panes) {
    const face = outward(ends)
    if (!face) continue
    const under = (half: number, gap: number) =>
      strip(face.out(-0.3), face.out(0.8), half, height - UNDER, height - UNDER, (cell, h) => atMost(cell, h, gap))
    under(face.half, most)
    // And between one and the next, so the lawn has a straight edge along the wall.
    under(face.half + 2, Math.min(most, 0.6))
  }

  const caps = high.slice()
  // The gentle slope is over and above the real ground's own, so a bank meets it as soon as a lawn does.
  spread(low, survey, 1, EDGE, Infinity, inside)
  const pads = sills.slice()
  spread(sills, survey, 1, REACH, Infinity, inside)
  sills.forEach((h, i) => (low[i] = Math.max(low[i], h)))
  spread(high, survey, -1, WALL, BANKS)
  // Ground raised along a wall stays under the steps and windows beside it.
  caps.forEach((h, i) => (low[i] = Math.min(low[i], h)))
  pads.forEach((h, i) => {
    if (Number.isFinite(h)) low[i] = high[i] = h
  })
  pads.forEach((h, cell) => {
    if (Number.isFinite(h)) stands[cell] = 1
  })
  // The walk ends at the foot of a flight that goes up over it.
  // The survey saw no ground under the canopy of the loading docks, so the paving there only guesses.
  const open = paving.map((height, cell) =>
    pads[cell] > height + 0.3 ? NaN : underCanopy.has(cell) && !Number.isNaN(height) ? apron : height,
  )
  // The raised plaza between Buildings 04 and 08 has paving of its own, over what was surveyed there.
  const raised = ({ look }: OutsidePart) => look === 'deck' || look === 'plant'
  const repaved = new Set(underCanopy)
  underParts('08-upper-plaza', raised, (cell) => {
    if (Number.isNaN(open[cell])) return
    open[cell] = NaN
    repaved.add(cell)
  })
  layPaving({ paving: open, pads, plain, low, high }, stands)
  noSpikes(low, high, heights)
  // The ground is drawn evenly from cell to cell, so what rises under a building showed over the deck along its wall.
  for (const [cell, height] of top)
    for (let row = -WALL_CELLS; row <= WALL_CELLS; row++)
      for (let column = -WALL_CELLS; column <= WALL_CELLS; column++) {
        const other = cell + row * columns + column
        if (!inside[other] || top.has(other) || Number.isFinite(pads[other])) continue
        high[other] = Math.min(high[other], height - UNDER)
        low[other] = Math.min(low[other], high[other])
      }
  // What is a little over a deck it meets comes down to it at the edge, or grass hid the edge in teeth.
  const edges = new Map<number, number>()
  for (const [cell, height] of top)
    if (Number.isNaN(open[cell]))
      for (const other of [-1, 0, 1].flatMap((row) => [-1, 0, 1].map((column) => cell + row * columns + column))) {
        if (Number.isFinite(pads[other]) || (Number.isNaN(open[other]) && (top.has(other) || inside[other]))) continue
        const ground = Number.isNaN(open[other]) ? Math.min(heights[other], high[other]) : open[other]
        const over = ground - height + UNDER
        if (over > 0 && over < (Number.isNaN(open[other]) ? LAWN_FLUSH : FLUSH))
          edges.set(other, Math.min(edges.get(other) ?? Infinity, height - UNDER))
      }
  for (const [cell, height] of edges) {
    high[cell] = height
    low[cell] = Number.isNaN(open[cell]) ? Math.min(low[cell], height) : height
  }
  // The hill up to the Dining Hall's terrace is as surveyed, up to the walls on two sides of it.
  const [a, b, c, d] = hillCorners.map(([east, north]) => {
    const place = terracePlace(east, north)
    return [...cellAt(main.at(...place)), east, north] as const
  })
  // Each corner has where it is on the hill in place of a height, one of the two at a time.
  const over = (k: 2 | 3) => {
    const all = new Map<number, number>()
    for (const three of [
      [a, b, c],
      [a, c, d],
    ])
      fill(
        three.map((p) => [p[0], p[1], p[k]] as const),
        (cell, value) => all.set(cell, value),
      )
    return all
  }
  const norths = over(3)
  for (const [cell, east] of over(2)) {
    const height = hillHeight(east, norths.get(cell)!)
    if (height !== undefined) low[cell] = high[cell] = height
  }
  // The car park beside it, and the terrace itself: a walk's paving was laid over its west end.
  for (const { corners, height: most } of [...underTerrace, terraceYard]) {
    const [p, q, r, s] = corners.map(
      ([east, north]) => [...cellAt(main.at(...terracePlace(east, north))), most] as const,
    )
    for (const three of [
      [p, q, r],
      [p, r, s],
    ])
      fill(three, (cell, height) => {
        high[cell] = Math.min(high[cell], height)
        if (low[cell] > height) low[cell] = height
      })
  }
  // That plaza, the planted roofs north of 07 and the grass round those lie over the ground, and over what rises to
  // it under their walls.
  const covers: [string, (part: OutsidePart) => boolean, number?][] = [
    ['08-upper-plaza', raised],
    // The grass bank's own rim runs into the ground.
    ['07-north-terrace', ({ what }) => !what.startsWith('Grass bank')],
    ['07-north-terrace', ({ what }) => what.startsWith('Grass bank'), 4.8],
    ['07-planted-roofs', () => true],
    ['07-west-terrace', () => true],
    ['07-winter-garden', ({ what }) => what === 'Flat side roof' || what.startsWith('Planted bank')],
    ['05-court-stair', lowerCourt, -1],
    ['07-terrace', lowerCourt, -1],
    // You see in between Neyoh's two pairs of glass doors.
    ['residence-1-middle', ({ what }) => /^ground storey under|^Sill of the lower/.test(what)],
  ]
  for (const [id, own, least = 0] of covers)
    underParts(id, own, (cell, height) => {
      if (height < floor1 + least) return
      for (let row = -WALL_CELLS; row <= WALL_CELLS; row++)
        for (let column = -WALL_CELLS; column <= WALL_CELLS; column++) {
          const other = cell + row * columns + column
          if (other !== cell && !inside[other]) continue
          high[other] = Math.min(high[other], height - UNDER)
          low[other] = Math.min(low[other], high[other])
        }
    })
  // The lawn is level up to the foot of its wall, and the walk up to its head.
  const [start, end] = LAWN_WALL.ends
  const long = Math.hypot(end[0] - start[0], end[1] - start[1])
  const beside = (metres: number) =>
    LAWN_WALL.ends.map(
      ([x, y]): XY => [x + ((end[1] - start[1]) / long) * metres * 2, y - ((end[0] - start[0]) / long) * metres * 2],
    )
  const [foot, head] = [LAWN_WALL.foot, LAWN_WALL.head].map((pair) => pair.map((height) => floor1 + height))
  const [headFrom, headTo] = beside(1.6)
  strip(headFrom, headTo, 0.85, head[0], head[1], (cell, height) => {
    low[cell] = Math.max(low[cell], height)
    high[cell] = Math.max(high[cell], height)
  })
  const [footFrom, footTo] = beside(-0.7)
  strip(footFrom, footTo, 1.45, foot[0], foot[1], (cell, height) => {
    high[cell] = Math.min(high[cell], height)
    low[cell] = Math.min(low[cell], high[cell])
  })
  const [lawnFrom, lawnTo] = WELL_LAWN.heights.map((height) => floor1 + height)
  const [lawnWest, lawnEast] = WELL_LAWN.ends.map(([x, z]) => cellAt(main.at(x, z)))
  strip(lawnWest, lawnEast, WELL_LAWN.half, lawnFrom, lawnTo, (cell, height) => {
    low[cell] = high[cell] = height
  })
  // Steps down to a door between walls, below all that the survey saw, and the floor at their foot.
  const sink = (cell: number, height: number) => {
    for (const row of [-1, 0, 1])
      for (const column of [-1, 0, 1]) {
        const other = cell + row * columns + column
        high[other] = Math.min(high[other], height - UNDER)
        low[other] = Math.min(low[other], high[other])
      }
  }
  for (const flight of stairs) {
    if (flight.low === undefined) continue
    const [foot, head] = [cellAt(flight.foot), cellAt(flight.head)]
    const at = (t: number): XY => [foot[0] + (head[0] - foot[0]) * t, foot[1] + (head[1] - foot[1]) * t]
    for (const { from, to, up } of treadsOf(flight)) {
      // As low as the step before it, which the drawn ground is too coarse to follow.
      const under = floor1 + flight.low + flight.rise! * (up - 1 / flight.steps)
      strip(at(from), at(to), flight.width / 2, under, under, sink)
    }
  }
  for (const id of ['residence-1-middle', '04-north-pit', '04-north-court'])
    underParts(id, ({ what }) => what.startsWith('Sunken '), sink)
  underParts(
    'residence-1-middle',
    ({ what }) => what === 'Wall under the upper walk',
    (cell, height) => {
      high[cell] = Math.min(high[cell], height - UNDER)
      low[cell] = Math.min(low[cell], high[cell])
    },
  )
  // A terrace's ground, or a bank against a wall, stands over a walk below it from the wall on. Drawn evenly from cell to
  // cell it came through the foot of the wall in teeth, so it starts a little way in.
  open.forEach((height, cell) => {
    if (Number.isNaN(height)) return
    for (let row = -WALL_CELLS; row <= WALL_CELLS; row++)
      for (let column = -WALL_CELLS; column <= WALL_CELLS; column++) {
        const other = cell + row * columns + column
        if (!inside[other] && !(top.get(other)! > height + 1)) continue
        if (!Number.isNaN(open[other]) || Number.isFinite(pads[other])) continue
        high[other] = Math.min(high[other], height)
        low[other] = Math.min(low[other], high[other])
      }
  })
  const pack = (limit: Float32Array) =>
    Uint16Array.from(limit, (h) => (Number.isFinite(h) ? Math.round((h - base) * 100) : 0))
  return { low: pack(low), high: pack(high), onGround, repaved }
}

/** The cells within `BESIDE` of those that have a height, each with the nearest of them and how many metres off it is. */
function around(heights: Float32Array) {
  const reach = Math.ceil(BESIDE * 2)
  const near = new Map<number, { cell: number; far: number }>()
  heights.forEach((height, cell) => {
    if (Number.isNaN(height) || ![1, -1, columns, -columns].some((by) => Number.isNaN(heights[cell + by]))) return
    // Past the grid's west side the next cell is one of its east side.
    const own = cell % columns
    for (let row = -reach; row <= reach; row++)
      for (let column = Math.max(-reach, -own); column <= Math.min(reach, columns - 1 - own); column++) {
        const far = Math.hypot(row, column) / 2
        const other = cell + row * columns + column
        if (far <= BESIDE && Number.isNaN(heights[other]) && (near.get(other)?.far ?? Infinity) > far)
          near.set(other, { cell, far })
      }
  })
  return near
}

/** The roads and walks at their measured height, and the ground beside them brought to it over `BESIDE`. `pads` are the
 * sills. `stands` marks the cells that keep their own limits. */
function layPaving(limits: Record<'paving' | 'pads' | 'plain' | 'low' | 'high', Float32Array>, stands: Uint8Array) {
  const { paving, pads, plain, low, high } = limits
  paving.forEach((height, cell) => {
    if (!Number.isNaN(height)) low[cell] = high[cell] = height
  })
  const sills = around(pads.map((height) => (Number.isFinite(height) ? height : NaN)))
  for (const [cell, { cell: edge, far }] of around(paving)) {
    const sill = sills.get(cell)
    if (sill && !stands[cell] && Math.abs(pads[sill.cell] - paving[edge]) < 0.3) {
      // The gap between a walk's end and the door is as even as the walk.
      low[cell] = high[cell] = (paving[edge] * sill.far + pads[sill.cell] * far) / (sill.far + far)
      continue
    }
    const [height, off] = [plain[cell], paving[edge] - plain[edge]]
    if (!(Math.abs(off) < 2)) {
      // Beside a retaining wall the walk is even up to its edge.
      if (far < 0.75 && !stands[cell]) low[cell] = high[cell] = paving[edge]
      continue
    }
    const share = far / BESIDE
    const level = height + off * (1 - share * share * (3 - 2 * share))
    // Looser and looser, until it is the map's own ground.
    const loose = 0.25 * share
    if (stands[cell]) low[cell] = Math.min(Math.max(low[cell], level - loose), high[cell])
    else [low[cell], high[cell]] = [level - loose, level + loose]
  }
}

/** The way back from `unpacked`. */
export function packed(cells: Uint16Array, other?: Uint16Array) {
  const bytes = new Uint8Array(CELLS * 2)
  let last = 0
  cells.forEach((height, i) => {
    if (!height) return
    const off = height - (other?.[i] || likely(cells, i, last))
    const code = off < 0 ? -off * 2 : off * 2 + 1
    bytes[i] = code & 255
    bytes[CELLS + i] = code >> 8
    last = height
  })
  return bytes
}

/** Carries each limit outwards at its slope, down from the lowest a cell may be (`way` 1) or up from the highest. */
function spread(
  limit: Float32Array,
  { heights, measured }: ReturnType<typeof surveyed>,
  way: 1 | -1,
  most: number,
  /** The most that it falls or climbs in half a metre where the real ground does. */
  bank: number,
  /** The cells under a building, if it stops there. */
  inside?: Uint8Array,
) {
  /** How many cells under a building each has come through. */
  const through = new Uint8Array(CELLS)
  const slope = (way === 1 ? FILL : CUT) * 0.5
  let edge: number[] = []
  limit.forEach((h, i) => {
    if (Number.isFinite(h)) edge.push(i)
  })
  while (edge.length) {
    const next = new Set<number>()
    for (const i of edge)
      for (const [j, far] of [
        [i - 1, 1],
        [i + 1, 1],
        [i - columns, 1],
        [i + columns, 1],
        [i - columns - 1, Math.SQRT2],
        [i - columns + 1, Math.SQRT2],
        [i + columns - 1, Math.SQRT2],
        [i + columns + 1, Math.SQRT2],
      ]) {
        if (j < 0 || j >= CELLS || Math.abs((i % columns) - (j % columns)) > 1) continue
        const roofed = inside?.[j] && !measured[j] ? through[i] + 1 : 0
        if (roofed > THROUGH) continue
        const known = way === 1 || (measured[i] && measured[j])
        const climb = known ? Math.max(way * (heights[i] - heights[j]) || 0, 0) : 0
        const height = limit[i] - way * Math.min(slope * far + climb, bank * far)
        const over = way * (height - heights[j])
        // The map guesses where the survey has nothing, so a limit goes on to the first reading.
        if (!(over < most && over > (measured[j] ? -SPARE : -WALL)) || way * (height - limit[j]) < 0.001) continue
        limit[j] = height
        through[j] = roofed
        next.add(j)
      }
    edge = [...next]
  }
}
