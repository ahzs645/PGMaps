import type { Place } from '@/lib/mapApps/places'
import { selectArea, validateView, type Selection, type View } from './area'

export type FrameRect = { x: number; y: number; width: number; height: number }

// MapLibre unprojects layout points in the map's own coordinate space. The
// action bar can move the middle of the frame away from the camera centre.
export async function frameView(
  rect: FrameRect,
  camera: { zoom: number; bearing: number; pitch: number },
  unproject: (point: [number, number]) => Promise<[number, number]>,
): Promise<View> {
  const { x, y, width, height } = rect
  if (width <= 0 || height <= 0 || Math.abs(camera.bearing) > 0.001 || Math.abs(camera.pitch) > 0.001)
    throw Error('Return the map to north up to select an area.')
  const [[west, north], [east, south], [lng, lat]] = await Promise.all([
    unproject([x, y]),
    unproject([x + width, y + height]),
    unproject([x + width / 2, y + height / 2]),
  ])
  const view: View = { bounds: [west, south, east, north], camera: { lng, lat, z: camera.zoom } }
  validateView(view)
  if (lng < west || lng > east || lat < south || lat > north) throw Error('Zoom in to select one continuous area.')
  return view
}

export function reframe(original: Selection, view: View, records: Place[] | undefined): Selection {
  validateView(view)
  // Only the street tiles move for a tool snapshot. A polygon has its own fixed footprint.
  if (original.polygon) return original
  if (original.toolName || !records) return { ...original, ...view }
  return { ...selectArea(view, original.mode, records, original.note), versions: original.versions }
}
