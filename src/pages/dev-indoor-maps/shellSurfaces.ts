/** What the triangles of the exterior drawings are, by their own colours, and how to cut one by a plane. No DOM. */
import { bayColours } from './loadingBay'

/** What a face of the exterior is. `edge` is the rim of a roof or a slab, and `inside` what shows of the
 * rooms. The last three are the loading bay's: its roll-up doors, the metal
 * round it and what is painted yellow. */
export type SurfaceKind =
  | 'wall'
  | 'edge'
  | 'roof'
  | 'slope'
  | 'deck'
  | 'glass'
  | 'skylight'
  | 'frame'
  | 'rail'
  | 'stair'
  | 'inside'
  | 'gate'
  | 'cladding'
  | 'guard'

// The drawing's colours, from `prepare-exterior.py`.
const frames = new Set([0x305465, 0x617e91, 0x526c79, 0x527f8d, 0x355968, 0xc3dcdf])
const panes = new Set([0x4e8794, 0x83b4bf, 0x9ccbd2, 0xb5d7de, 0x60959e, 0x89b6bb])
const rails = new Set([0x274654, 0x406576])
const treads = new Set([0x92abb8, 0xd2e0e3])
const rooms = new Set([0x8c9faa, 0xaac3ce, 0xa9c3ce])
const DECK = 0xd5dedf
/** A skylight's panes are this, a little lighter or darker by their slope. */
const SKYLIGHT = [0x8f, 0xb8, 0xc0]
/** Lower than this, an upright face is an edge. */
const EDGE = 0.6

export function kindOf(colour: number, up: number, height: number, low: number): SurfaceKind {
  if (frames.has(colour)) return 'frame'
  if (panes.has(colour)) return up > 0.2 ? 'skylight' : 'glass'
  if (rails.has(colour)) return 'rail'
  if (treads.has(colour)) return 'stair'
  if (rooms.has(colour)) return 'inside'
  if (colour === bayColours.gate) return 'gate'
  if (colour === bayColours.cladding) return 'cladding'
  if (colour === bayColours.guard) return 'guard'
  if (up < 0.2) return height < EDGE ? 'edge' : 'wall'
  // The Sport Centre's courts.
  if (low < 0.1) return 'inside'
  const [r, g, b] = [colour >> 16, (colour >> 8) & 255, colour & 255].map((c, i) => c - SKYLIGHT[i])
  if (r === g && g === b && Math.abs(r) < 24) return 'skylight'
  return colour === DECK ? 'deck' : up > 0.985 ? 'roof' : 'slope'
}

export type Point = [x: number, y: number, z: number]

/** Cuts a flat shape in two by a plane: `off` is the distance from it, and the first part is where that is not negative. */
export function split(shape: Point[], off: (p: Point) => number): [Point[], Point[]] {
  const far = shape.map(off)
  if (far.every((d) => d >= -1e-4)) return [shape, []]
  if (far.every((d) => d <= 1e-4)) return [[], shape]
  const parts: [Point[], Point[]] = [[], []]
  shape.forEach((p, i) => {
    const j = (i + 1) % shape.length
    if (far[i] >= 0) parts[0].push(p)
    if (far[i] <= 0) parts[1].push(p)
    if (far[i] * far[j] >= 0) return
    const t = far[i] / (far[i] - far[j])
    const cross = p.map((v, k) => v + (shape[j][k] - v) * t) as Point
    parts[0].push(cross)
    parts[1].push(cross)
  })
  return parts
}

/** Which way round a ring runs: 1 or -1. */
export const turned = (ring: number[][]) =>
  Math.sign(
    ring.reduce((sum, [x, z], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * z, 0),
  )

export function holds(ring: number[][], x: number, z: number) {
  let odd = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, az], [bx, bz]] = [ring[i], ring[j]]
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd
  }
  return odd
}
