/** The doors of the live view as solid panels that stand in their own doorways. No DOM and no map. */
import { storeyElevation, type FloorScene } from '../mapFloors'
import type { LiveDoor } from './livePaint'
import { lightOf } from './roomFill'

/** Metres each side of the doorway's line, and above its sill: over the cut walls, which are 0.6 m. */
const HALF = 0.13
const SHUT = 0.68
/** An open door is a strip across the floor that can be walked over. */
const OPEN = 0.07

/** Position and colour for each corner, as `floorMesh` draws what stands on a floor. */
export function doorPanels(scene: FloorScene, doors: readonly LiveDoor[]) {
  const { frame } = scene
  const out: number[] = []
  for (const { doorway, open, colour } of doors) {
    if (!doorway) continue
    const [[ax, az], [bx, bz]] = doorway.line
    const metres = Math.hypot(bx - ax, bz - az)
    if (!metres) continue
    const [dx, dz] = [(HALF * (bz - az)) / metres, (HALF * (ax - bx)) / metres]
    const foot = storeyElevation(scene.storey) + doorway.sill
    const ring = [
      [ax - dx, az - dz],
      [bx - dx, bz - dz],
      [bx + dx, bz + dz],
      [ax + dx, az + dz],
    ]
    const top = ring.map(([x, z]) => frame.put(x, z, foot + (open ? OPEN : SHUT)))
    const low = ring.map(([x, z]) => frame.put(x, z, foot))
    const light = lightOf(colour)
    const shade = light.map((c) => c * 0.84)
    const face = (corners: readonly (readonly number[])[], rgb: readonly number[]) => {
      for (const i of [0, 1, 2, 2, 3, 0]) out.push(...corners[i], ...rgb)
    }
    face(top, light)
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      face([top[i], low[i], low[j], top[j]], shade)
    }
  }
  return new Float32Array(out)
}
