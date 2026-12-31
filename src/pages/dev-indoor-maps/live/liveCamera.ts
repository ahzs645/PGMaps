/** Where the camera stands for each way of looking at a building. No DOM and no map. */
import type { LiveBuilding } from './buildings'

export const liveViews = ['3d', 'flat', 'stacked'] as const
export type LiveView = (typeof liveViews)[number]

const PITCH: Record<LiveView, number> = { '3d': 40, flat: 0, stacked: 66 }

/** All of the building in a map of this size, in metres of Web Mercator ground to a CSS pixel. */
export function frameLive(building: LiveBuilding, view: LiveView, width: number, height: number) {
  // The longer way lies across a wide screen, or up a tall one.
  const across = width >= height || view === 'stacked'
  const pitch = PITCH[view]
  const bearing = across ? building.across : building.up
  const turn = ((bearing - building.plan) * Math.PI) / 180
  const box = (a: number, b: number) => Math.abs(a * Math.cos(turn)) + Math.abs(b * Math.sin(turn))
  const [x, z] = [building.x, building.z].map(([low, high]) => high - low)
  const [wide, deep] = [box(x, z), box(z, x)]
  const lean = (pitch * Math.PI) / 180
  const stack = view === 'stacked' ? building.gap * (building.floors.length - 1) * Math.sin(lean) : 0
  // What is near the camera is drawn larger than the middle.
  const near = 1 + 0.22 * Math.sin(lean)
  const metres = Math.max(
    (wide * near) / Math.max(120, width - 48),
    ((deep * Math.cos(lean) + stack) * near) / Math.max(120, height - 96),
  )
  return { pitch, bearing, metres }
}
/** Zoom for so many metres to a pixel, on a web map of 512-pixel tiles. */
export const zoomFor = (metres: number, latitude: number) =>
  Math.log2((40075016.68557849 * Math.cos((latitude * Math.PI) / 180)) / 512 / metres)
