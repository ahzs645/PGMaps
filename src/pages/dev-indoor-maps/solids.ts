/** Simple solids for the things that stand outdoors on the campus map: turned shapes and straight bars. */
import type { Frame } from './mapFloors'
import { drawnRgb } from './presentation'

export type XY = [number, number]
export type RGB = readonly [number, number, number]

export type Vector = readonly [east: number, north: number, up: number]

export const STEEL: RGB = [31, 94, 92]
export const GLOBE: RGB = [240, 238, 224]
export const CONCRETE: RGB = [168, 167, 160]
export const GREY: RGB = [148, 154, 156]
export const TIMBER: RGB = [188, 106, 54]
export const BEAM: RGB = [128, 68, 38]

const kept = new WeakSet<RGB>()
/** A colour that is the same in the dark, where a drawing's others turn round: a flag's white must not go black. */
export function keptColour(colour: RGB) {
  kept.add(colour)
  return colour
}

export type Ring = readonly [radius: number, height: number]
export type Piece = (x: number, y: number, up: number, colour: RGB, facing: number) => void
/** Begin a piece at a place, `ground` metres above the sea. */
export type Start = (at: XY, ground: number) => Piece

/** Light from one side, so a round post does not read as a flat strip. */
export const shade = (east: number, north: number) => 0.86 + 0.14 * (-0.6 * east + 0.8 * north)

/** A surface turned about the vertical through the middle, between two angles in radians. */
export function turned(add: Piece, profile: readonly Ring[], colour: RGB, sides: number, from = 0, to = 2 * Math.PI) {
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

/** A straight bar with level ends, `wide` across and `deep` down from the line between two points. */
export function bar(add: Piece, from: Vector, to: Vector, wide: number, deep: number, colour: RGB) {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
  const run = Math.hypot(dx, dy)
  // An upright bar has no direction of its own.
  const [c, s] = run ? [dx / run, dy / run] : [1, 0]
  const [ox, oy] = [(-s * wide) / 2, (c * wide) / 2]
  const quad = (a: Vector, b: Vector, d: Vector, e: Vector, light: number) => {
    for (const p of [a, b, d, a, d, e]) add(...p, colour, light)
  }
  const corner = (p: Vector, side: number, down: number): Vector => [p[0] + side * ox, p[1] + side * oy, p[2] - down]
  quad(corner(from, 1, 0), corner(from, -1, 0), corner(to, -1, 0), corner(to, 1, 0), 1)
  for (const side of [1, -1])
    quad(
      corner(from, side, deep),
      corner(to, side, deep),
      corner(to, side, 0),
      corner(from, side, 0),
      shade(-side * s, side * c),
    )
  for (const [p, out] of [
    [from, -1],
    [to, 1],
  ] as const)
    quad(corner(p, 1, deep), corner(p, -1, deep), corner(p, -1, 0), corner(p, 1, 0), shade(out * c, out * s))
}

export function upright(add: Piece, [x, y]: Vector, top: number, wide: number, colour: RGB) {
  bar(add, [x - wide / 2, y, top], [x + wide / 2, y, top], wide, top, colour)
}

/** One flat face, seen from both sides. */
export function slab(add: Piece, [a, b, c, d]: Vector[], colour: RGB) {
  const [u, v] = [b, d].map((p) => p.map((value, i) => value - a[i]))
  const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const size = Math.hypot(...normal)
  const level = Math.abs(normal[2]) / size
  const light = level + (1 - level) * shade(normal[0] / size, normal[1] / size)
  for (const p of [a, b, c, a, c, d]) add(...p, colour, light)
}

/** A shelter's own axes: metres along its long side, across it to the right, and up. */
export const placed = (toward: number) => {
  const [s, c] = [Math.sin((toward * Math.PI) / 180), Math.cos((toward * Math.PI) / 180)]
  return (ahead: number, right: number, up: number): Vector => [ahead * s + right * c, ahead * c - right * s, up]
}

/**
 * Interleaved position and colour in the main building's frame, for whatever `draw` adds. A floor's
 * drawing has no ground to hide the part of a piece below it, so `draw` leaves that out for a floor.
 */
export function pieceVertices(frame: Pick<Frame, 'locate' | 'metre'>, dark: boolean, draw: (start: Start) => void) {
  const out: number[] = []
  const lit = new Map<RGB, Map<number, number[]>>()
  const paint = (colour: RGB, light: number) => {
    let shades = lit.get(colour)
    if (!shades) lit.set(colour, (shades = new Map()))
    let rgb = shades.get(light)
    if (!rgb)
      shades.set(
        light,
        (rgb = drawnRgb(
          colour.map((c) => c * light),
          dark && !kept.has(colour),
        ).map((c) => c / 255)),
      )
    return rgb
  }
  draw((at, ground) => {
    const [x, y, z] = frame.locate(at, ground)
    // Height and distance keep separate scales in the building's frame.
    const metre = 1 / (2 * Math.PI * 6378137 * Math.cos((at[1] * Math.PI) / 180))
    return (east, north, up, colour, light) => {
      const [r, g, b] = paint(colour, light)
      out.push(x + east * metre, y - north * metre, z + up * frame.metre, r, g, b)
    }
  })
  return new Float32Array(out)
}
