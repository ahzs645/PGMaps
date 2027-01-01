/** Simple solids for the things that stand outdoors on the campus map: turned shapes and straight bars. */
import { rockFaces } from '@/lib/rocks/rocks'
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
    const [cosA, sinA, cosB, sinB] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)]
    const middle = (a + b) / 2
    const [cosM, sinM] = [Math.cos(middle), Math.sin(middle)]
    for (let k = 1; k < profile.length; k++) {
      const [[r, h], [s, j]] = [profile[k - 1], profile[k]]
      // An outward face rises along the profile and an inward one falls. The more level it is, the
      // more it is lit from above, so the globes look round from any side.
      const slope = Math.hypot(s - r, j - h)
      const side = (j - h) / slope
      const above = Math.max(0, (r - s) / slope)
      const light = above + (1 - above) * shade(side * cosM, side * sinM)
      if (r) {
        add(r * cosA, r * sinA, h, colour, light)
        add(r * cosB, r * sinB, h, colour, light)
        add(s * cosB, s * sinB, j, colour, light)
      }
      if (s) {
        add(r * cosA, r * sinA, h, colour, light)
        add(s * cosB, s * sinB, j, colour, light)
        add(s * cosA, s * sinA, j, colour, light)
      }
    }
  }
}

/** A rock (docs/rocks.md) about the piece's own middle, from `low` up to `high`. */
export function rock(add: Piece, across: number, low: number, high: number, turn: number, colour: RGB, plain = false) {
  for (const face of rockFaces({ kind: 'stone', at: [0, 0, low], size: [across, across, high - low], turn }, plain)) {
    const [a, b, c] = face
    const [u, v] = [b, c].map((p) => p.map((n, k) => n - a[k]))
    const facing = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const size = Math.hypot(...facing) || 1
    const above = Math.max(0, facing[2] / size)
    const light = above + (1 - above) * shade(facing[0] / size, facing[1] / size)
    for (const [x, y, up] of face) add(x, y, up, colour, light)
  }
}

/** A straight bar with level ends, `wide` across and `deep` down from the line between two points. */
export function bar(add: Piece, from: Vector, to: Vector, wide: number, deep: number, colour: RGB) {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
  const run = Math.hypot(dx, dy)
  // An upright bar has no direction of its own.
  const [c, s] = run ? [dx / run, dy / run] : [1, 0]
  const [ox, oy] = [(-s * wide) / 2, (c * wide) / 2]
  // Thousands of these are drawn at once, so no corner is an array of its own.
  const corner = (p: Vector, side: number, down: number, light: number) =>
    add(p[0] + side * ox, p[1] + side * oy, p[2] - down, colour, light)
  corner(from, 1, 0, 1)
  corner(from, -1, 0, 1)
  corner(to, -1, 0, 1)
  corner(from, 1, 0, 1)
  corner(to, -1, 0, 1)
  corner(to, 1, 0, 1)
  for (let side = 1; side >= -1; side -= 2) {
    const light = shade(-side * s, side * c)
    corner(from, side, deep, light)
    corner(to, side, deep, light)
    corner(to, side, 0, light)
    corner(from, side, deep, light)
    corner(to, side, 0, light)
    corner(from, side, 0, light)
  }
  for (let out = -1; out <= 1; out += 2) {
    const p = out < 0 ? from : to
    const light = shade(out * c, out * s)
    corner(p, 1, deep, light)
    corner(p, -1, deep, light)
    corner(p, -1, 0, light)
    corner(p, 1, deep, light)
    corner(p, -1, 0, light)
    corner(p, 1, 0, light)
  }
}

export function upright(add: Piece, [x, y]: Vector, top: number, wide: number, colour: RGB) {
  bar(add, [x - wide / 2, y, top], [x + wide / 2, y, top], wide, top, colour)
}

/** One flat face, seen from both sides. */
export function slab(add: Piece, [a, b, c, d]: Vector[], colour: RGB) {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const [vx, vy, vz] = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]
  const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
  const size = Math.hypot(nx, ny, nz)
  const level = Math.abs(nz) / size
  const light = level + (1 - level) * shade(nx / size, ny / size)
  add(a[0], a[1], a[2], colour, light)
  add(b[0], b[1], b[2], colour, light)
  add(c[0], c[1], c[2], colour, light)
  add(a[0], a[1], a[2], colour, light)
  add(c[0], c[1], c[2], colour, light)
  add(d[0], d[1], d[2], colour, light)
}

/** A shelter's own axes: metres along its long side, across it to the right, and up. */
export const placed = (toward: number) => {
  const [s, c] = [Math.sin((toward * Math.PI) / 180), Math.cos((toward * Math.PI) / 180)]
  return (ahead: number, right: number, up: number): Vector => [ahead * s + right * c, ahead * c - right * s, up]
}

/** Draws pieces one after another, and keeps the colours and the room that it needs for them. */
export function piecePen(frame: Pick<Frame, 'locate' | 'metre'>, dark: boolean) {
  let out = new Float32Array(1 << 15)
  let length = 0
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
  const start: Start = (at, ground) => {
    const [x, y, z] = frame.locate(at, ground)
    // Height and distance keep separate scales in the building's frame.
    const metre = 1 / (2 * Math.PI * 6378137 * Math.cos((at[1] * Math.PI) / 180))
    // The corners of a face are all of one colour.
    let last: RGB | undefined
    let shone = 0
    let rgb: number[] = []
    return (east, north, up, colour, light) => {
      if (colour !== last || light !== shone) {
        rgb = paint(colour, light)
        last = colour
        shone = light
      }
      if (length + 6 > out.length) {
        const more = new Float32Array(2 * out.length)
        more.set(out)
        out = more
      }
      out[length] = x + east * metre
      out[length + 1] = y - north * metre
      out[length + 2] = z + up * frame.metre
      out[length + 3] = rgb[0]
      out[length + 4] = rgb[1]
      out[length + 5] = rgb[2]
      length += 6
    }
  }
  return (draw: (start: Start) => void) => {
    length = 0
    draw(start)
    return out.slice(0, length)
  }
}

/**
 * Interleaved position and colour in the main building's frame, for whatever `draw` adds. A floor's
 * drawing has no ground to hide the part of a piece below it, so `draw` leaves that out for a floor.
 */
export const pieceVertices = (
  frame: Pick<Frame, 'locate' | 'metre'>,
  dark: boolean,
  draw: (start: Start) => void,
): Float32Array => piecePen(frame, dark)(draw)
