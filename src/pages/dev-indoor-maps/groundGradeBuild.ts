/**
 * Works out `campus-grade.bin`: how low and how high the ground may be round the buildings (`groundGrade.ts`).
 *
 * Doors, terraces, steps and the flights outdoors each set the height they need. From there the limit rises or
 * falls at a gentle slope until it meets the surveyed ground. It stops at a drop bigger than `WALL`: that is a
 * retaining wall or a storey, not a gap to close.
 */
import type { Outline } from './campus'
import type { GroundHeight } from './campusGround'
import { doorSill, type WallDoor } from './exteriorDoors'
import { gradeGrid, type Grade } from './groundGrade'
import { RAISED_FLOOR, type Frame, type Venue } from './mapFloors'
import { hillCorners, hillHeight, terracePlace, yard as terraceYard } from './diningTerrace'
import { bayYard } from './loadingBay'
import { ramps, stairs } from './outdoorPieces'
import type { XY } from './walking'
import storeys from './wall-storeys.json'

/** A bank up to a terrace, and one down to a sill: metres of height for each metre. */
const FILL = 0.25
const CUT = 0.4
/** The biggest difference that is a gap between two surveys rather than a wall. */
const WALL = 1.7
/** The most that the ground is raised to a terrace or a step. */
const EDGE = 0.8
/** The ground stays this far under what stands on it, so the two never flicker. */
const UNDER = 0.05
/** Cells that a walk's edge is smeared over in the survey. */
const SMEAR = 5
/** Past this far on the easy side of the survey a limit does nothing. */
const SPARE = 0.3

const { west, north, step, columns, rows, base } = gradeGrid
const CELLS = columns * rows
const cellOf = ([x, y]: XY) => Math.round(y) * columns + Math.round(x)
/** Column and row of a place, in cells. */
const cellAt = ([lng, lat]: readonly number[]): XY => [(lng - west) / step[0] - 0.5, (north - lat) / step[1] - 0.5]
/** At this corner of Building 10 the ground really climbs to the terrace, so it isn't a walk that the survey saw. */
const BANK = cellAt([-122.81443, 53.894245])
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
      for (const j of [i - 1, i + 1, i - columns, i + columns])
        if (j >= 0 && j < CELLS && Number.isNaN(heights[j])) {
          heights[j] = heights[i]
          next.push(j)
        }
    edge = next
  }
  return { heights, measured }
}

/** Every cell in a triangle or beside its edge, with the height there. */
function fill(corners: readonly (readonly [number, number, number])[], visit: (cell: number, height: number) => void) {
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

/** What `prepare-exterior.py` paints the outdoor decks, the steps, and the slabs of rooms and roofs. */
const DECK = 0xd5dedf
const TREAD = 0xa9c3ce
const SLABS = new Set([0xaac3ce, 0xa4bbc9, 0xc6dbe1, 0xb6cfd9, 0xd5e5e7])
const FRAME = 0x305465
const LEAF = 0x4e8794
/** A door's leaf stands this much over its floor. */
const KICK = 0.2
/** The ground is raised this far to a way in. */
const REACH = 3

/** Floor 1 of these stands this much off the others'. */
const OWN_FLOOR: Record<string, number> = { '08': RAISED_FLOOR, '10': RAISED_FLOOR }
/** Building 09, roughly. `wall-storeys.json` has no outline of it. */
const NINE: XY[] = [
  [29, -97],
  [42, -100],
  [74, -111],
  [90, -82],
  [38, -55],
  [29, -61],
]
const NINE_FLOOR = -1
/** How far Floor 1 is over the drawing's zero beside an outside wall. */
function floorBy([x, z]: XY) {
  const within = NINE.reduce((odd, [a, b], i) => {
    const [c, d] = NINE[(i + 1) % NINE.length]
    return b > z !== d > z && x < a + ((z - b) / (d - b)) * (c - a) ? !odd : odd
  }, false)
  if (within) return NINE_FLOOR
  const distance = ([a, b]: number[], [c, d]: number[]) => {
    const t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (z - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2 || 1)))
    return Math.hypot(x - a - t * (c - a), z - b - t * (d - b))
  }
  const own = storeys.find(
    ({ building, ring }) =>
      building in OWN_FLOOR && ring.some((point, i) => distance(point, ring[(i + 1) % ring.length]) < 1),
  )
  return own ? OWN_FLOOR[own.building] : 0
}

interface Shell {
  venue: Venue
  shell: Outline & { hidden?: number }
  frame: Pick<Frame, 'at'>
  /** Metres above the datum of the drawing's zero. */
  base: number
}

export function buildGrade(shells: readonly Shell[], doors: readonly WallDoor[], ground: GroundHeight): Grade {
  const survey = surveyed(ground)
  const { heights } = survey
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
  const panes: { ends: [XY, XY]; height: number }[] = []
  /** The model's own doors, with the floor's height. */
  const leaves: { ends: [XY, XY]; height: number }[] = []
  /** Walls a storey high, from their foot. */
  const walls: { ends: [XY, XY]; height: number }[] = []
  /** The outside walls of Floor 1, with the floor's height. */
  const bases: { ends: [XY, XY]; height: number }[] = []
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
        if (ends.length === 2 && colour === FRAME) panes.push(face)
        if (ends.length === 2 && colour === LEAF && most - least > 1.5)
          leaves.push({ ends, height: face.height - KICK })
        if (ends.length === 2 && most - least > 2.5) walls.push(face)
        if (ends.length === 2 && venue === 'main' && least <= 0 && most > 2) {
          const middle = [0, 2].map(
            (axis) => (Math.min(...k.map((v) => p[v + axis])) + Math.max(...k.map((v) => p[v + axis]))) / 2,
          )
          bases.push({ ends, height: zero + floorBy(middle as XY) })
        }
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

  // The survey saw a raised walk or a roof where the storey under it is open. The ground there is that in front.
  const covered = new Map<number, number>()
  // The survey is a smooth surface, so a walk's edge reaches past the walk.
  for (const { cell, height } of flat)
    for (let row = -SMEAR; row <= SMEAR; row++)
      for (let column = -SMEAR; column <= SMEAR; column++) {
        const near = cell + row * columns + column
        covered.set(near, Math.max(covered.get(near) ?? 0, height))
      }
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
    if (face && Math.hypot(face.out(0)[0] - BANK[0], face.out(0)[1] - BANK[1]) > 12)
      clear(face.out, face.half + 1.5, height, 8, true)
  }
  for (const door of doors) clear(outOf(door), door.width / 2 + 1, doorSill(door), 6, false)
  // Not a way in on the storey above.
  for (const door of doors) {
    const [out, sill] = [outOf(door), doorSill(door)]
    strip(out(-1), out(3), door.width / 2 + 1, sill, sill, (cell) => {
      if (Math.abs(heights[cell] - sill) < WALL) beneath.delete(cell)
    })
  }
  for (const [cell, height] of beneath) {
    if (!(heights[cell] > height)) continue
    heights[cell] = height
    high[cell] = height
  }

  // So is the ground in front of the loading docks, where the survey climbs to the canopy over it.
  const { frame: main } = shells.find(({ venue }) => venue === 'main')!
  const yard = bayYard()
  const [front, dock] = [yard.from, yard.to].map(([x, z]) => cellAt(main.at(x, z)))
  const apron = heights[cellOf(front)]
  strip(front, dock, yard.half, apron, apron, (cell, height) => {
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

  const landings: XY[] = []
  for (const flight of [...stairs, ...ramps]) {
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
    const end = door ? doorSill(door) : start + (flight.rise ?? 0.15 * steps)
    // A little wider, as the drawn ground is coarser than these cells.
    const landing = 'landing' in flight ? (flight.landing as (typeof stairs)[number]['landing']) : undefined
    const level = start + ((end - start) * (landing?.after ?? 0)) / (steps || 1) - UNDER
    const [first, second] = landing
      ? [on(foot, (landing.from * run) / 2), on(foot, (landing.to * run) / 2)]
      : [foot, foot]
    if (landing) {
      strip(foot, first, flight.width / 2 + 0.7, start - UNDER, level, atMost)
      strip(first, second, flight.width / 2 + 0.7, level, level, atMost)
    }
    strip(second, head, flight.width / 2 + 0.7, landing ? level : start - UNDER, end - UNDER, atMost)
    strip(on(foot, -1), foot, half, start, start, meet)
    // Steps up to a porch have no ground to meet at their head.
    if (door || Math.abs(heights[cellOf(on(head, 1.5))] - end) < EDGE)
      strip(head, on(head, door ? 0.6 : 1.5), half, end, end, meet)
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
    landings.push(head)
  }

  for (const door of doors) {
    // The Sport Centre's way in is over a bridge, which already meets the ground.
    if (door.venue === '14') continue
    const out = outOf(door)
    if (landings.some(([x, y]) => Math.hypot(x - out(0)[0], y - out(0)[1]) < 4)) continue
    const sill = doorSill(door) - 0.02
    strip(out(-1), out(1.5), door.width / 2 + 0.6, sill, sill, meet)
  }

  // The other doors of the model, but for those onto a terrace.
  const terraces = new Map<number, number[]>()
  for (const { cell, height, slab } of flat) if (!slab) terraces.set(cell, [...(terraces.get(cell) ?? []), height])
  for (const { ends, height } of leaves) {
    const face = outward(ends)
    if (!face || landings.some(([x, y]) => Math.hypot(x - face.out(0)[0], y - face.out(0)[1]) < 8)) continue
    if (terraces.get(cellOf(face.out(1)))?.some((deck) => Math.abs(deck - height) < 1)) continue
    strip(face.out(-0.5), face.out(1.5), face.half + 0.3, height - UNDER, height - UNDER, (cell, h) => {
      if (!Number.isFinite(sills[cell]) && !inside[cell]) meet(cell, h)
    })
  }

  // Flush with the floor along the walls, but for a drop that is really there.
  for (const { ends, height } of bases) {
    const face = outward(ends)
    if (face)
      strip(face.out(-0.5), face.out(1), face.half + 0.2, height - 0.1, height - 0.1, (cell, h) => {
        if (!inside[cell]) atLeast(cell, h, EDGE)
      })
  }

  // Under the windows.
  for (const { ends, height } of panes) {
    const face = outward(ends)
    if (face)
      strip(face.out(-0.3), face.out(0.8), face.half, height - UNDER, height - UNDER, (cell, h) => atMost(cell, h, 1))
  }

  const caps = high.slice()
  spread(low, survey, 1, EDGE)
  const pads = sills.slice()
  spread(sills, survey, 1, REACH)
  sills.forEach((h, i) => (low[i] = Math.max(low[i], h)))
  spread(high, survey, -1, WALL)
  // Ground raised along a wall stays under the steps and windows beside it.
  caps.forEach((h, i) => (low[i] = Math.min(low[i], h)))
  pads.forEach((h, i) => {
    if (Number.isFinite(h)) low[i] = high[i] = h
  })
  // From the steps west of 08 to the door the walk is level, and goes down to the drawing's sill at its end.
  const [below, way] = [stairs.find(({ id }) => id === 'building-08-west'), doors.find(({ id }) => id === '08-267')]
  if (below && way) {
    const [foot, end] = [cellAt(below.foot), outOf(way)(1.1)]
    const level = heights[cellOf(foot.map((v, k) => v + (end[k] - v) * 0.2) as XY)]
    const down = foot.map((v, k) => v + (end[k] - v) * 0.5) as XY
    const lay = (cell: number, height: number) => {
      if (!Number.isFinite(pads[cell])) low[cell] = high[cell] = height
    }
    strip(foot, down, below.width / 2, level, level, lay)
    strip(down, end, below.width / 2, level, doorSill(way), lay)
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
  const [p, q, r, s] = terraceYard.corners.map(
    ([east, north]) => [...cellAt(main.at(...terracePlace(east, north))), terraceYard.height] as const,
  )
  for (const three of [
    [p, q, r],
    [p, r, s],
  ])
    fill(three, (cell, height) => (high[cell] = Math.min(high[cell], height)))
  const pack = (limit: Float32Array) =>
    Uint16Array.from(limit, (h) => (Number.isFinite(h) ? Math.round((h - base) * 100) : 0))
  return { low: pack(low), high: pack(high) }
}

/** Carries each limit outwards at its slope, down from the lowest a cell may be (`way` 1) or up from the highest. */
function spread(limit: Float32Array, { heights, measured }: ReturnType<typeof surveyed>, way: 1 | -1, most: number) {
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
        if (j < 0 || j >= CELLS) continue
        const height = limit[i] - way * slope * far
        const over = way * (height - heights[j])
        // The map guesses where the survey has nothing, so a limit goes on to the first reading.
        if (!(over < most && over > (measured[j] ? -SPARE : -WALL)) || way * (height - limit[j]) < 0.001) continue
        limit[j] = height
        next.add(j)
      }
    edge = [...next]
  }
}
