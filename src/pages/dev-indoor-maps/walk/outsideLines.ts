/**
 * The edges of what `outside/` puts on the buildings, for laying over a photo. The prepared lines of the main building
 * come from the drawing alone, and know nothing of it. No DOM.
 */
import { outsideFaces, plainLooks, toPlan, type OutsideGroup } from '../outside'
import { creases } from './creases'
import type { LineLayer } from './lines'

/** Kept to what a photo shows as an edge: plants and rocks have none, and handles are too small. */
const layers: Record<keyof typeof plainLooks, LineLayer | undefined> = {
  wall: 'buildings',
  'wall-pale': 'buildings',
  'wall-dark': 'buildings',
  roof: 'buildings',
  'roof-slope': 'buildings',
  deck: 'buildings',
  stone: 'buildings',
  frame: 'buildings',
  glass: 'openings',
  door: 'openings',
  'door-frame': 'openings',
  rail: 'railings',
  'door-handle': undefined,
  plant: undefined,
}

/** Six numbers a line, its two ends, by layer. Lines shorter than `least` metres are left out. */
export function outsideLines(groups: readonly OutsideGroup[], least: number): [LineLayer, Float32Array][] {
  return groups.flatMap((group) => {
    const faces = new Map<LineLayer, number[]>()
    for (const part of group.parts) {
      if (part.shape === 'rocks') continue
      for (const { corners, look } of outsideFaces(part, 'simple')) {
        const layer = layers[look]
        if (!layer) continue
        const spots = corners.map((corner) => {
          const [x, z] = toPlan(group, corner)
          return [x, corner[2], z]
        })
        const list = faces.get(layer) ?? []
        faces.set(layer, list)
        for (let k = 1; k + 1 < spots.length; k++) list.push(...spots[0], ...spots[k], ...spots[k + 1])
      }
    }
    return [...faces].map(([layer, list]): [LineLayer, Float32Array] => [layer, creases(list, least)])
  })
}
