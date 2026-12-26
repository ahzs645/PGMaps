/**
 * What stands in the campus's tall halls, as triangles: columns, beams, rails, walls and glass from `indoor-halls.json`.
 *
 * Each hall has axes of its own: `t` metres along it, `u` across and `h` above Floor 1. Pure geometry, with no colours,
 * map or graphics card. `hallMesh.ts` draws the result.
 */
export type Point = [t: number, u: number, h: number]
type XY = [number, number]

interface Common {
  what: string
  material: string
  /** The same again at the other side of the hall. */
  mirror?: boolean
  /** The same again at each of these places along the hall. */
  at?: number[]
  /** The floors that show it. Without it, all of the hall's. */
  floors?: string[]
  /** For glass: how much of what is behind it is covered, from 0 to 1. */
  clear?: number
  /** The way into the hall, for what stands at one end of it. */
  inward?: number[]
  source: string
  sure: 'high' | 'medium' | 'low'
}
export type HallPart = Common &
  (
    | { shape: 'beam'; size: number[]; lines: number[][][] }
    /** From and to along, across and up. */
    | { shape: 'box'; boxes: number[][] }
    /** Flat shapes seen from inside the hall only, so a near wall never hides the floor. */
    | { shape: 'wall'; line: number[][]; from: number; to: number }
    | { shape: 'face'; faces: number[][][] }
    /** The floor's own covering, from and to along and across. */
    | { shape: 'floor'; areas: number[][]; height: number }
    /** The drawing's own walls round this area, carried up to a height. */
    | { shape: 'raise'; area: number[]; to: number }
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
  /** Materials of the drawing that this hall has its own of. */
  swaps?: { area: number[]; materials: Record<string, string> }[]
  parts: HallPart[]
}

/** One flat face: its corners in order, and where they are on it in metres for the pattern. */
export interface Face {
  corners: Point[]
  place: XY[]
  material: string
  /** Out of what it belongs to, or into the hall for a wall. */
  normal: Point
  /** Drawn only from the side that `normal` points to. */
  oneSided: boolean
  /** The way into the hall from its side of it: this is cut low while the viewer is behind it. Zero for the middle. */
  inward: XY
  /** 1 for what is solid. */
  cover: number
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

/** Every face of a hall on one floor, in the hall's own metres. */
export function hallFaces(hall: Hall, floor: string): Face[] {
  const out: Face[] = []
  const middle = hall.middle as Point
  for (const part of hall.parts) {
    if ((part.floors && !part.floors.includes(floor)) || part.shape === 'raise') continue
    for (const along of part.at ?? [0])
      for (const side of part.mirror ? [1, -1] : [1]) {
        const move = ([t, u, h]: number[]): Point => [t + along, side * u, h]
        const add = (faces: { corners: Point[]; place: XY[]; normal: Point }[], oneSided = false) => {
          for (const face of faces) {
            const upright: XY = oneSided && Math.abs(face.normal[2]) < 0.5 ? [face.normal[0], face.normal[1]] : [0, 0]
            // A floor to walk on in the middle of the hall never goes.
            const inward: XY = part.inward ? (part.inward as XY) : part.mirror ? [0, -side] : upright
            out.push({ ...face, material: part.material, oneSided, inward, cover: part.clear ?? 1 })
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
                ]),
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
