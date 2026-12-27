/**
 * What the outside of the campus's buildings has beyond the prepared drawings: whole buildings that no drawing has,
 * upper parts, roofs, canopies, frames, columns, glazing and rails. It comes from the files in `outside/`.
 *
 * Every part has a plain look for the simple map and a material of `building-materials.json` for "Real materials". A
 * part or a cut with `only` belongs to one of the two: fine detail is `real`. Pure geometry, no DOM and no map.
 *
 * A group has axes of its own on the drawing's plan: `t` metres along it, `u` to the left of that, seen from above, and
 * `h` above Floor 1. Rings run anticlockwise from above, and a wall's outside is on the right of its line.
 */
import type { Venue } from './mapFloors'
import { beam, flat, type Point } from './hallFrames'
import type { Shell } from './shellFaces'
import { kindOf, split, turned, type Point as Spot, type SurfaceKind } from './shellSurfaces'

type XY = [number, number]
export type Look = 'simple' | 'real'

/** The simple map's colours: the drawings' own. */
export const plainLooks = {
  wall: 0x8a9da9,
  'wall-pale': 0xa7b8be,
  'wall-dark': 0x758c9d,
  roof: 0xd4e5e7,
  'roof-slope': 0xb6cfd9,
  deck: 0xd5dedf,
  glass: 0x83b4bf,
  frame: 0x617e91,
  rail: 0x406576,
  stone: 0x9aa9b0,
  door: 0x4e8794,
  'door-frame': 0x305465,
  'door-handle': 0xdeeae8,
  plant: 0xa8c4a4,
} as const

interface Common {
  what: string
  look: keyof typeof plainLooks
  material: string
  only?: Look
  /** It stands on the ground, which may cover its foot. Without it, the part shows even where the map's ground is higher. */
  ground?: boolean
  /** The same again on the other side of the group's own line. */
  mirror?: boolean
  /** The same again, moved so far along, or along and across. */
  at?: (number | number[])[]
  source: string
  sure: 'high' | 'medium' | 'low'
}
export type OutsidePart = Common &
  (
    | { shape: 'beam'; size: number[]; lines: number[][][] }
    /** From and to along, across and up. */
    | { shape: 'box'; boxes: number[][] }
    /** A block on any plan. `to` is one height, or one for each corner of a roof that slopes as one plane. */
    | {
        shape: 'block'
        ring: number[][]
        from: number
        to: number | number[]
        roof?: { look: keyof typeof plainLooks; material: string }
        /** Also closed underneath, for what hangs over. */
        under?: boolean
      }
    /** Upright walls along a line. */
    | { shape: 'wall'; line: number[][]; from: number; to: number }
    /** Flat shapes, each corner along, across and up. */
    | { shape: 'face'; faces: number[][][] }
    /** Panes on a wall, each from and to along the line, and up. `out` is how far they stand off it, 0.05 if not given. */
    | {
        shape: 'panes'
        line: number[][]
        panes: number[][]
        out?: number
        /** Bars over each pane: how many panes across and up, and how wide the bars are. */
        bars?: {
          across: number
          up: number
          wide?: number
          look: keyof typeof plainLooks
          material: string
          only?: Look
        }
      }
    /** Turned about an upright line: radius and height, from the bottom up. */
    | {
        shape: 'round'
        middle: number[]
        profile: number[][]
        sides?: number
        /** Only from one bearing to the other, in degrees to the left of `t`. */
        arc?: [number, number]
      }
    /** Posts, a top rail and level bars under it. */
    | { shape: 'rail'; line: number[][]; height: number; apart: number; bars?: number; upright?: number }
  )
/** Everything of the drawing inside this goes. The area has no hollows. */
export interface OutsideCut {
  what: string
  area: number[][]
  from?: number
  to?: number
  /** Only these. */
  of?: SurfaceKind[]
  only?: Look
}
export interface OutsideGroup {
  id: string
  name: string
  /** The building's number, for the years. */
  building: string
  /** The drawing it belongs to, or `site` for a building with none, which is placed on the main building's plan. */
  on: Venue | 'site'
  origin: number[]
  along: number[]
  /** The basemap's own shapes that it stands in for. */
  footprints?: number[]
  cuts?: OutsideCut[]
  /** An open floor shows it whole, in place of its own older copy of what the cuts take out (`floorOutside.ts`). */
  whole?: boolean
  /** That copy also has a foot among the floor's own walls and plates: whatever Floor 2 or higher draws in here goes. */
  feet?: number[][]
  parts: OutsidePart[]
}
/** The vertices from `first` on, with their material and their place on the face in metres. */
export interface OwnFaces {
  first: number
  materials: string[]
  places: number[]
}
export interface OutsideFace {
  corners: Point[]
  place: XY[]
  look: keyof typeof plainLooks
  material: string
  ground: boolean
}

/** Cuts a ring without holes into triangles, as places in the ring. */
export function triangles(ring: readonly (readonly number[])[]): number[][] {
  const left = ring.map((_, i) => i)
  const way = turned(ring as number[][]) || 1
  const side = (a: number, b: number, c: number) =>
    way *
    ((ring[b][0] - ring[a][0]) * (ring[c][1] - ring[a][1]) - (ring[b][1] - ring[a][1]) * (ring[c][0] - ring[a][0]))
  const out: number[][] = []
  while (left.length > 3) {
    const n = left.length
    let ear = left.findIndex((b, i) => {
      const [a, c] = [left[(i + n - 1) % n], left[(i + 1) % n]]
      if (side(a, b, c) <= 1e-9) return false
      return !left.some(
        (p) => p !== a && p !== b && p !== c && side(a, b, p) > -1e-9 && side(b, c, p) > -1e-9 && side(c, a, p) > -1e-9,
      )
    })
    // Corners in one line leave no ear, and take up no room.
    if (ear < 0) ear = 0
    out.push([left[(ear + n - 1) % n], left[ear], left[(ear + 1) % n]])
    left.splice(ear, 1)
  }
  out.push(left)
  return out
}

type Raw = { corners: Point[]; place: XY[] }
const across = (points: number[][], i: number) => {
  const [a, b] = [points[i], points[i + 1]]
  const run = Math.hypot(b[0] - a[0], b[1] - a[1])
  return { a, b, run, way: [(b[0] - a[0]) / run, (b[1] - a[1]) / run] as XY }
}
/** Turns a shape as wide and high as a wall into four corners on it, `out` metres off. */
const onWall = (line: number[][], [s0, s1, h0, h1]: number[], out: number): Raw => {
  const { a, way } = across(line, 0)
  const spot = (s: number, h: number): Point => [a[0] + way[0] * s + way[1] * out, a[1] + way[1] * s - way[0] * out, h]
  const corners = [spot(s0, h0), spot(s1, h0), spot(s1, h1), spot(s0, h1)]
  return {
    corners,
    place: [
      [s0, h0],
      [s1, h0],
      [s1, h1],
      [s0, h1],
    ],
  }
}

/** The faces of one part, in its group's metres. */
export function outsideFaces(part: OutsidePart, look: Look): OutsideFace[] {
  if (part.only && part.only !== look) return []
  const out: OutsideFace[] = []
  const ground = part.ground ?? false
  const add = (faces: Raw[], own: { look: keyof typeof plainLooks; material: string } = part) => {
    for (const { corners, place } of faces) out.push({ corners, place, look: own.look, material: own.material, ground })
  }
  switch (part.shape) {
    case 'beam':
      for (const [a, b] of part.lines) add(beam(a as Point, b as Point, part.size))
      break
    case 'box':
      for (const [t0, t1, u0, u1, h0, h1] of part.boxes)
        add(
          beam(
            [(t0 + t1) / 2, (u0 + u1) / 2, h0],
            [(t0 + t1) / 2, (u0 + u1) / 2, h1],
            // A post's own width goes across.
            [u1 - u0, t1 - t0],
          ),
        )
      break
    case 'block': {
      const { ring, from, to } = part
      const top = ring.map((_, i) => (typeof to === 'number' ? to : to[i]))
      let run = 0
      ring.forEach((a, i) => {
        const j = (i + 1) % ring.length
        const b = ring[j]
        const next = run + Math.hypot(b[0] - a[0], b[1] - a[1])
        add([
          {
            corners: [
              [a[0], a[1], from],
              [b[0], b[1], from],
              [b[0], b[1], top[j]],
              [a[0], a[1], top[i]],
            ],
            place: [
              [run, from],
              [next, from],
              [next, top[j]],
              [run, top[i]],
            ],
          },
        ])
        run = next
      })
      const lid = (heights: number[]) => {
        const whole = flat(ring.map(([t, u], i): Point => [t, u, heights[i]]))
        return triangles(ring).map((three) => ({
          corners: three.map((k) => whole.corners[k]),
          place: three.map((k) => whole.place[k]),
        }))
      }
      add(lid(top), part.roof)
      if (part.under) add(lid(ring.map(() => from)))
      break
    }
    case 'wall':
      for (let i = 0, run = 0; i + 1 < part.line.length; i++) {
        const { a, b, run: length } = across(part.line, i)
        add([
          {
            corners: [
              [a[0], a[1], part.from],
              [b[0], b[1], part.from],
              [b[0], b[1], part.to],
              [a[0], a[1], part.to],
            ],
            place: [
              [run, part.from],
              [run + length, part.from],
              [run + length, part.to],
              [run, part.to],
            ],
          },
        ])
        run += length
      }
      break
    case 'face':
      for (const face of part.faces) {
        const whole = flat(face as Point[])
        // Seen along its steepest axis, so that an upright face is not a line.
        const [x, y, z] = whole.normal.map(Math.abs)
        const seen = face.map(([t, u, h]) => (z >= x && z >= y ? [t, u] : x >= y ? [u, h] : [t, h]))
        add(
          triangles(seen).map((three) => ({
            corners: three.map((k) => whole.corners[k]),
            place: three.map((k) => whole.place[k]),
          })),
        )
      }
      break
    case 'panes': {
      const off = part.out ?? 0.05
      const bars = part.bars && (!part.bars.only || part.bars.only === look) ? part.bars : undefined
      for (const [s0, s1, h0, h1] of part.panes) {
        add([onWall(part.line, [s0, s1, h0, h1], off)])
        if (!bars) continue
        const half = (bars.wide ?? 0.08) / 2
        const strips = [
          ...Array.from({ length: bars.across + 1 }, (_, i) => {
            const s = s0 + ((s1 - s0) * i) / bars.across
            return [Math.max(s0, s - half), Math.min(s1, s + half), h0, h1]
          }),
          ...Array.from({ length: bars.up + 1 }, (_, i) => {
            const h = h0 + ((h1 - h0) * i) / bars.up
            return [s0, s1, Math.max(h0, h - half), Math.min(h1, h + half)]
          }),
        ]
        add(
          strips.map((strip) => onWall(part.line, strip, off + 0.03)),
          bars,
        )
      }
      break
    }
    case 'round': {
      const { middle, profile, sides = 24, arc = [0, 360] } = part
      const [start, turn] = [arc[0], arc[1] - arc[0]].map((degrees) => (degrees * Math.PI) / 180)
      const spot = ([r, h]: number[], k: number): Point => {
        const angle = start + (turn * k) / sides
        return [middle[0] + r * Math.cos(angle), middle[1] + r * Math.sin(angle), h]
      }
      for (let i = 1; i < profile.length; i++) {
        const [low, high] = [profile[i - 1], profile[i]]
        const wide = (turn * Math.max(low[0], high[0])) / sides
        const level = Math.abs(low[1] - high[1]) < 1e-6
        for (let k = 0; k < sides; k++) {
          const corners = [spot(low, k), spot(low, k + 1), spot(high, k + 1), spot(high, k)]
          add([
            {
              corners,
              place: level
                ? corners.map(([t, u]): XY => [t, u])
                : [
                    [k * wide, low[1]],
                    [(k + 1) * wide, low[1]],
                    [(k + 1) * wide, high[1]],
                    [k * wide, high[1]],
                  ],
            },
          ])
        }
      }
      break
    }
    case 'rail':
      for (let i = 0; i + 1 < part.line.length; i++) {
        const [a, b] = [part.line[i], part.line[i + 1]] as Point[]
        const run = Math.hypot(b[0] - a[0], b[1] - a[1])
        const at = (t: number, up: number): Point => [
          a[0] + (b[0] - a[0]) * t,
          a[1] + (b[1] - a[1]) * t,
          a[2] + (b[2] - a[2]) * t + up,
        ]
        const posts = Math.max(1, Math.round(run / part.apart))
        for (let k = i ? 1 : 0; k <= posts; k++) add(beam(at(k / posts, 0), at(k / posts, part.height), [0.06, 0.06]))
        add(beam(at(0, part.height), at(1, part.height), [0.07, 0.06]))
        if (look === 'simple') continue
        const bars = part.bars ?? 0
        for (let k = 1; k <= bars; k++) {
          const up = (part.height * k) / (bars + 1)
          add(beam(at(0, up), at(1, up), [0.025, 0.025]))
        }
        if (part.upright) {
          const count = Math.round(run / part.upright)
          for (let k = 1; k < count; k++) add(beam(at(k / count, 0.08), at(k / count, part.height), [0.02, 0.02]))
        }
      }
  }
  const moves = (part.at ?? [0]).map((by) => (typeof by === 'number' ? [by, 0] : by))
  const sides = part.mirror ? [1, -1] : [1]
  if (moves.length === 1 && !moves[0][0] && !moves[0][1] && sides.length === 1) return out
  return moves.flatMap(([dt, du]) =>
    sides.flatMap((side) =>
      out.map((face) => ({
        ...face,
        corners: face.corners.map(([t, u, h]): Point => [t + dt, side * (u + du), h]),
      })),
    ),
  )
}

/** From a group's own metres to its drawing's plan. */
export const toPlan = (
  { origin, along: [ax, az] }: Pick<OutsideGroup, 'origin' | 'along'>,
  [t, u]: readonly number[],
): XY => [origin[0] + t * ax + u * az, origin[1] + t * az - u * ax]
/** And back. */
export const fromPlan = (
  { origin, along: [ax, az] }: Pick<OutsideGroup, 'origin' | 'along'>,
  [x, z]: readonly number[],
): XY => {
  const [dx, dz] = [x - origin[0], z - origin[1]]
  return [dx * ax + dz * az, dx * az - dz * ax]
}

interface Cut {
  planes: ((p: Spot) => number)[]
  box: number[]
  of?: SurfaceKind[]
}
const cutOf = (group: OutsideGroup, { area, from = -Infinity, to = Infinity, of }: OutsideCut): Cut => {
  const ring = area.map((p) => toPlan(group, p))
  const way = turned(ring)
  return {
    of,
    box: [0, 1]
      .flatMap((k) => [Math.min(...ring.map((p) => p[k])), Math.max(...ring.map((p) => p[k]))])
      .concat(from, to),
    planes: [
      ...(from > -Infinity ? [([, y]: Spot) => y - from] : []),
      ...(to < Infinity ? [([, y]: Spot) => to - y] : []),
      ...ring.map(([ax, az], i) => {
        const [bx, bz] = ring[(i + 1) % ring.length]
        const run = Math.hypot(bx - ax, bz - az)
        return ([x, , z]: Spot) => (way * ((bx - ax) * (z - az) - (bz - az) * (x - ax))) / run
      }),
    ],
  }
}

/** What the cuts leave of the triangle whose corners start at `i`, or nothing where none of them touches it. */
function cutTriangle({ positions: p, colors, indices, walls }: Shell, cuts: Cut[], i: number) {
  const three = indices.subarray(i, i + 3)
  const spots = [...three].map((k): Spot => [p[3 * k], p[3 * k + 1], p[3 * k + 2]])
  const [xs, ys, zs] = [0, 1, 2].map((k) => spots.map((q) => q[k]))
  const range = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs), Math.min(...ys), Math.max(...ys)]
  const near = cuts.filter(
    ({ box }) =>
      range[0] < box[1] &&
      range[1] > box[0] &&
      range[2] < box[3] &&
      range[3] > box[2] &&
      range[4] <= box[5] &&
      range[5] >= box[4],
  )
  if (!near.length) return
  const [a, b, c] = spots
  const [u, v] = [b, c].map((q) => q.map((value, k) => value - a[k]))
  const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const rgb = (colors[3 * three[0]] << 16) | (colors[3 * three[0] + 1] << 8) | colors[3 * three[0] + 2]
  const wall =
    walls?.get(three[0]) ?? ([(range[0] + range[1]) / 2, (range[2] + range[3]) / 2, range[5] - range[4]] as const)
  const kind = kindOf(rgb, Math.abs(cross[1]) / (Math.hypot(...cross) || 1), wall[2], range[4])
  let rest = [spots]
  let changed = false
  for (const { planes, of } of near) {
    if (of && !of.includes(kind)) continue
    rest = rest.flatMap((shape) => {
      const outer: Spot[][] = []
      let inner = shape
      for (const plane of planes) {
        const [keep, far] = split(inner, plane)
        if (far.length > 2) outer.push(far)
        inner = keep
        if (inner.length < 3) return [shape]
      }
      changed = true
      return outer
    })
  }
  return changed ? { rest, wall: kind === 'wall' || walls?.has(three[0]) ? wall : undefined } : undefined
}

const cutsOf = (groups: readonly OutsideGroup[], look: Look) =>
  groups.flatMap((group) =>
    (group.cuts ?? []).filter(({ only }) => !only || only === look).map((cut) => cutOf(group, cut)),
  )

/** What the groups' cuts leave of each triangle that they touch, by where its corners start in `indices`. */
export function cutTriangles(shell: Shell, groups: readonly OutsideGroup[], look: Look): Map<number, Spot[][]> {
  const cuts = cutsOf(groups, look)
  const found = new Map<number, Spot[][]>()
  for (let i = 0; i < shell.indices.length; i += 3) {
    const cut = cutTriangle(shell, cuts, i)
    if (cut) found.set(i, cut.rest)
  }
  return found
}

/** The drawing without what the cuts take out of it. */
function cutShell<T extends Shell>(shell: T, cuts: Cut[]): T {
  if (!cuts.length) return shell
  const { positions: p, colors, indices } = shell
  const points: number[] = []
  const tints: number[] = []
  const next: number[] = []
  const walls = new Map(shell.walls)
  const ends = [shell.common, shell.solidEnd, shell.hidden ?? 0, shell.rooted ?? 0]
  const moved = [0, 0, 0, 0]
  const first = p.length / 3
  for (let i = 0; i < indices.length; i += 3) {
    const cut = cutTriangle(shell, cuts, i)
    if (!cut) next.push(indices[i], indices[i + 1], indices[i + 2])
    else
      for (const shape of cut.rest) {
        const start = first + points.length / 3
        if (cut.wall) walls.set(start, cut.wall)
        for (const spot of shape) {
          points.push(...spot)
          tints.push(...colors.subarray(3 * indices[i], 3 * indices[i] + 3))
        }
        for (let k = 1; k + 1 < shape.length; k++) next.push(start, start + k, start + k + 1)
      }
    ends.forEach((end, k) => {
      if (i + 3 <= end) moved[k] = next.length
    })
  }
  return {
    ...shell,
    walls,
    positions: join(p, points),
    colors: join(colors, tints),
    indices: Uint32Array.from(next),
    common: moved[0],
    solidEnd: moved[1],
    ...(shell.hidden === undefined ? {} : { hidden: moved[2] }),
    ...(shell.rooted === undefined ? {} : { rooted: moved[3] }),
  }
}
export function join<T extends Float32Array | Uint8Array>(before: T, after: number[]): T {
  const out = new (before.constructor as new (length: number) => T)(before.length + after.length)
  out.set(before)
  out.set(after, before.length)
  return out
}

export const emptyShell = (): Shell => ({
  positions: new Float32Array(),
  colors: new Uint8Array(),
  indices: new Uint32Array(),
  labels: [],
  common: 0,
  solidEnd: 0,
})

/** The drawing as the groups say its outside is, for one of the two looks. */
export function withOutside<T extends Shell>(
  shell: T,
  groups: readonly OutsideGroup[],
  look: Look,
): T & { own: OwnFaces } {
  const base = cutShell(shell, cutsOf(groups, look))
  const first = base.positions.length / 3
  const points: number[] = []
  const tints: number[] = []
  const materials: string[] = []
  const places: number[] = []
  const standing: number[] = []
  const clear: number[] = []
  for (const group of groups)
    for (const part of group.parts)
      for (const { corners, place, look: own, material, ground } of outsideFaces(part, look)) {
        const start = first + points.length / 3
        const colour = plainLooks[own]
        const spots = corners.map((corner): Spot => {
          const [x, z] = toPlan(group, corner)
          return [x, corner[2], z]
        })
        const [a, b, c] = spots
        const [u, v] = [b, c].map((q) => q.map((value, k) => value - a[k]))
        const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        const size = Math.hypot(...cross) || 1
        const [nx, ny, nz] = cross.map((q) => q / size)
        // The drawings' walls have a colour each, and their sloping faces a shade. A little of it keeps corners in view.
        const light = Math.abs(ny) < 0.2 ? 0.97 + 0.05 * (nz * nz - nx * nx) : 0.94 + 0.06 * Math.abs(ny)
        for (const [i, spot] of spots.entries()) {
          points.push(...spot)
          tints.push(
            ...[colour >> 16, (colour >> 8) & 255, colour & 255].map((c) => Math.min(255, Math.round(c * light))),
          )
          materials.push(material)
          places.push(...place[i])
        }
        for (let k = 1; k + 1 < spots.length; k++) (ground ? standing : clear).push(start, start + k, start + k + 1)
      }
  const { indices, common, solidEnd } = base
  return {
    ...base,
    positions: join(base.positions, points),
    colors: join(base.colors, tints),
    indices: Uint32Array.from([
      ...indices.subarray(0, common),
      ...standing,
      ...indices.subarray(common, solidEnd),
      ...clear,
      ...indices.subarray(solidEnd),
    ]),
    common: common + standing.length,
    solidEnd: solidEnd + standing.length + clear.length,
    ...(base.rooted === undefined ? {} : { rooted: base.rooted + standing.length }),
    own: { first, materials, places },
  }
}
