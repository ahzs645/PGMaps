/**
 * The one way to put a rock in a scene: a kind, a place, a size and a turn give its faces (docs/rocks.md). The shapes
 * were made once with GeoloJS by `scripts/rocks/build.mjs`, so nothing is generated here, and a rock is the same on
 * the web and on a phone. No DOM and no map: each scene draws the faces its own way.
 */
import { fromBase64 } from '../bytes'
import raw from './rocks.generated.json'

/** Rounded by ice or water, worn with some flat sides, freshly broken, or flat and level on top. */
export type RockKind = 'boulder' | 'stone' | 'broken' | 'slab'
export interface Rock {
  kind?: RockKind
  /** The middle of it, and its lowest point: some of a rock is usually in the ground. */
  at: readonly [x: number, y: number, low: number]
  /** Metres long, wide and high, all of it. */
  size: readonly [long: number, wide: number, high: number]
  /** Degrees that its length is turned to the left of `x`. */
  turn?: number
  /** Which of the shapes it has. Without it, its place decides, so it is the same every time. */
  shape?: number
}
export type RockPoint = [x: number, y: number, up: number]

interface Shape {
  points: Int8Array
  fine: Uint8Array
  plain: Uint8Array
}
const shapes = Object.fromEntries(
  Object.entries(raw.shapes).map(([kind, list]) => [
    kind,
    list.map(
      ({ points, fine, plain }): Shape => ({
        points: new Int8Array(fromBase64(points).buffer),
        fine: fromBase64(fine),
        plain: fromBase64(plain),
      }),
    ),
  ]),
) as Record<RockKind, Shape[]>
export const rockKinds = Object.keys(shapes) as RockKind[]

const STEPS = 254
/** The same whole number every time for the same place, to a centimetre. */
const chosen = (x: number, y: number) =>
  Math.abs(Math.imul(Math.round(x * 100), 73_856_093) ^ Math.imul(Math.round(y * 100), 19_349_663))

/** Its triangles, each anticlockwise from outside: 110 of them, or 42 when it is `plain`. */
export function rockFaces(
  { kind = 'boulder', at: [x, y, low], size: [long, wide, high], turn = 0, shape }: Rock,
  plain = false,
): RockPoint[][] {
  const own = shapes[kind][(shape ?? chosen(x, y)) % shapes[kind].length]
  const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)]
  const corner = (i: number): RockPoint => {
    // In the file the second number is up, and the third to the right.
    const [along, up, right] = [0, 1, 2].map((k) => own.points[3 * i + k] / STEPS)
    const [a, b] = [along * long, -right * wide]
    return [x + a * c - b * s, y + a * s + b * c, low + (up + 0.5) * high]
  }
  const faces = plain ? own.plain : own.fine
  return Array.from({ length: faces.length / 3 }, (_, i) => [0, 1, 2].map((k) => corner(faces[3 * i + k])))
}
