import type { Location } from '../core/route'
import { clamp, mix } from '../core/route'
import { center, ground, overlook } from '../core/trail'
import { Shapes, type Point } from './shapes'
import * as T from 'three'

// The sequence after Michael stands on the hood is edited. Distances below
// move the camera and vehicles in the passing landscape only. Never feed the
// resulting station back into the map, the export, or the player's save.
export const escortStart = 2281.65
export const escortEnd = 2290
export function approachShot(loc: Location, time: number | null) {
  if (loc.stop.id !== 'overlook' || time === null || time < 2269.16 || time >= escortEnd) return loc
  const along = (start: number, end: number, from: number, to: number) =>
    overlook + mix(from, to, clamp((time - start) / (end - start)))
  let s
  if (time < 2271.24) s = along(2269.16, 2271.24, -91, -79)
  else if (time < 2273.38) s = along(2271.24, 2273.38, -75, -64)
  else if (time < 2276.69) s = along(2273.38, 2276.69, -43, -28)
  else if (time < 2279.13) s = along(2276.69, 2279.13, -26, -17)
  else if (time < escortStart) s = along(2279.13, escortStart, -16, -6)
  else s = along(2282.6, escortEnd, 21, 42)
  return { ...loc, s }
}

export function approachView(time: number | null) {
  if (time === null) return
  if (time >= 2269.16 && time < 2273.38) return 'wheel'
  if (time >= 2273.38 && time < 2276.69) return 'ridge'
  if (time >= 2276.69 && time < escortStart) return 'wheel'
  if (time >= escortStart && time < escortEnd) return 'escort'
}

// A short wall, open fence and the two kerbs follow the same cross
// section as the tyres. The gateway stays clear of the drivable lane.
export function approachFurniture(root: T.Group) {
  const g = new Shapes()
  const point = (s: number, d: number, h: number): Point => {
    const x = center('vegas', s) + d
    return [x, ground('vegas', x, s) + h, -s]
  }
  const panel = (row: number, d: number, tint: number, lift: number, width: number, height: number, len: number) => {
    const a = point(row, d, lift),
      b = point(row + len, d, lift)
    const dx = b[0] - a[0],
      dy = b[1] - a[1]
    g.block(
      tint,
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, -row - len * 0.5],
      [width, height, Math.hypot(dx, dy, len) + 0.012],
      [Math.atan2(dy, Math.hypot(dx, len)), -Math.atan2(dx, len), 0],
    )
  }
  for (let i = 0; i < 8; i++) {
    const row = overlook - 78 + 2.6 * i
    panel(row, -5.74, i % 2 ? 0x925d45 : 0x8d5942, 1.245, 0.21, 3.54, 2.6)
    panel(row, -5.74, 0xaa7558, 3.024, 0.256, 0.101, 2.6)
    g.block(0x764637, point(row, -5.74, 1.28), [0.31, 3.56, 0.236])
  }
  for (let j = 0; j < 10; j++) {
    const row = overlook - 22.4 + j * 2.35
    g.rod(0x604034, point(row, 4.47, -0.26), point(row, 4.47, 1.36), 0.038)
    if (j === 9) break
    for (const rise of [0.27, 0.58, 0.89, 1.2]) {
      g.rod(0x676260, point(row, 4.47, rise), point(row + 2.35, 4.47, rise), 0.009)
    }
  }
  for (let side = -1; side <= 1; side += 2)
    for (let j = 0; j < 38; j++) {
      const row = overlook + 17 + j
      panel(row, side * 3.67, 0xc9a98c, -0.032, 0.25, 0.342, 1)
      panel(row, side * 3.44, 0xad9079, 0.004, 0.24, 0.018, 1)
    }
  return g.mesh('Wall, fence and kerbs', root, new T.MeshStandardMaterial({ vertexColors: true }))
}
