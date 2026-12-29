/** The colours of rooms on the live view: plain ones, and fills as triangles that lie on a room's top. No DOM and no map. */
import { ShapeUtils, Vector2 } from 'three'
import { hexToRgb, rgbToHex } from '@/lib/color'
import { isInside } from '../areaShape'
import { facilityUses, washroomColour } from '../facilityPalette'
import { floorColours, type FloorScene } from '../mapFloors'
import { drawingColours } from '../presentation'

/** Above the room's own top, in metres: enough to win over it and far below the walls. */
const OVER = 0.03
/** A colour as WebGL takes it, each part from 0 to 1. */
export const lightOf = (hex: string) => hexToRgb(hex).map((c) => c / 255)
/** Three bytes of a drawing's colours as one number, to look up. */
export const codeAt = (list: Uint8Array, i: number) => (list[i] << 16) | (list[i + 1] << 8) | list[i + 2]

type Ring = readonly (readonly number[])[]
/** Without a last corner that only closes it. */
const openRing = (ring: Ring) => {
  const [first, last] = [ring[0], ring[ring.length - 1]]
  return ring.length > 1 && first[0] === last[0] && first[1] === last[1] ? ring.slice(0, -1) : ring
}
type Triangles = readonly (readonly number[])[]
const shapes = new WeakMap<FloorScene, Map<string, Triangles>>()
/** A room as triangles, in the frame's own units. */
export function trianglesOf(scene: FloorScene, id: string): Triangles {
  let known = shapes.get(scene)
  if (!known) shapes.set(scene, (known = new Map()))
  const last = known.get(id)
  if (last) return last
  // Corners are measured in metres from the room's own first one: a room is a tiny part of the map's square.
  const rings = (scene.rooms.get(id)?.rings ?? []).map(openRing).filter((ring) => ring.length > 2)
  const [ox, oy] = rings[0]?.[0] ?? [0, 0]
  const flat = (ring: Ring) =>
    ring.map(([x, y]) => new Vector2((x - ox) / scene.frame.metre, (y - oy) / scene.frame.metre))
  const around = (ring: Ring) => rings.filter((other) => other !== ring && isInside(ring[0], other))
  const triangles = rings.flatMap((outer) => {
    if (around(outer).length % 2) return []
    const holes = rings.filter((ring) => around(ring).length % 2 && isInside(ring[0], outer))
    const corners = [outer, ...holes].flat()
    return ShapeUtils.triangulateShape(flat(outer), holes.map(flat)).flatMap((face) => face.map((i) => corners[i]))
  })
  known.set(id, triangles)
  return triangles
}

/** Position and colour for each corner, as `floorMesh` draws what stands on a floor. */
export function roomFill(scene: FloorScene, tint: ReadonlyMap<string, string>) {
  const out: number[] = []
  for (const [id, colour] of tint) {
    const rgb = lightOf(colour)
    for (const [x, y, z] of trianglesOf(scene, id)) out.push(x, y, z + OVER * scene.frame.metre, ...rgb)
  }
  return new Float32Array(out)
}

/** Drawing colours as the bytes a drawing has for them: through its own way to the dark, so that they are the same. */
export const shownBytes = (colours: readonly string[], dark: boolean) =>
  floorColours(Uint8Array.from(colours.flatMap(hexToRgb)), dark)
/** The side of a room that stands, as `facilityFloorScene` shades it. */
const shaded = (hex: string) => rgbToHex(hexToRgb(hex).map((c) => c * 0.85) as [number, number, number])
/** The main building's drawings round the same shade up or down, so with the colours one step from it. */
const steps = [-1, 0, 1]
const roundShade = (hex: string) => {
  const [r, g, b] = hexToRgb(shaded(hex))
  return steps.flatMap((x) => steps.flatMap((y) => steps.map((z) => rgbToHex([r + x, g + y, b + z]))))
}
/**
 * The drawing with every room in one colour, and its lockers as plain as its walls. On the campus map a room's colour says what it is for, and here that
 * would be read as a state.
 */
export function plainRooms(scene: FloorScene, dark: boolean): FloorScene {
  const { other, ...rest } = drawingColours.rooms
  const { lockers, lockerSide, wallTop, wallSide } = drawingColours
  const uses = [
    ...new Set<string>([
      drawingColours.staff,
      ...Object.values(rest),
      ...Object.values(facilityUses).map(([colour]) => colour),
    ]),
  ].filter((colour) => colour !== other && colour !== washroomColour)
  const bytesOf = (list: readonly string[]) => {
    const bytes = shownBytes(list, dark)
    return list.map((_, i) => codeAt(bytes, 3 * i))
  }
  const plain = new Map([
    ...bytesOf(uses.flatMap(roundShade)).map((code) => [code, shownBytes([shaded(other)], dark)] as const),
    ...bytesOf(uses).map((code) => [code, shownBytes([other], dark)] as const),
    ...bytesOf([lockers]).map((code) => [code, shownBytes([wallTop], dark)] as const),
    ...bytesOf([lockerSide]).map((code) => [code, shownBytes([wallSide], dark)] as const),
  ])
  const colours = scene.colours.slice()
  for (let i = 0; i < colours.length; i += 3) {
    const next = plain.get(codeAt(colours, i))
    if (next) colours.set(next, i)
  }
  return { ...scene, colours }
}
