import type { ImageryBasemap } from '@/components/ui/imagery-basemap'
import { areaAt, type FloorHit, type Hits, type OverlayState } from './floorOverlay'
import type { XY } from './walking'

/** How the campus editor has the map. A visitor's map has none of this. */
export interface EditorMapView {
  /** The walls and roofs. Off leaves the outlines. */
  buildings: boolean
  /** Whether a floor opens when the map is close. Until then the buildings stay whole. */
  floors: boolean
  signs: boolean
  fences: boolean
  trees: boolean
  /** Room numbers and names on the floors. */
  labels: boolean
  /** How solid the floor and the outside of the buildings are, up to 1. */
  floor: number
  outside: number
  base: ImageryBasemap
  onBase: (base: ImageryBasemap) => void
  /** The outdoor paths are there to see, and a tap on one does nothing. */
  quietPaths: boolean
  /** A tap on a symbol outdoors goes to what is under it. */
  quietMarks: boolean
  /** Several things were under one tap. False leaves the tap to the first of them. */
  onSeveral: (taps: readonly Tap[], at: XY, openArea: (id: string) => void) => boolean
}
/** One thing under a tap on a floor. */
export type Tap = Exclude<FloorHit, { go: unknown }> | { area: string }

/**
 * Everything under a tap on a floor: the marks, the room, and the blocked area. A name on the floor speaks for its
 * room, whichever room it lies over, and a route's own button for nothing else.
 */
export function tapsAt(
  hits: Hits,
  floors: Pick<OverlayState, 'layer' | 'scene'>[],
  point: { x: number; y: number },
): Tap[] {
  const { x, y } = point
  const near = hits.filter(({ box, drawn, area }) => {
    const slack = drawn ? 4 : 0
    return !area && x >= box.x0 - slack && x <= box.x1 + slack && y >= box.y0 - slack && y <= box.y1 + slack
  })
  if (near.some(({ hit, drawn }) => drawn && hit && 'go' in hit)) return []
  const taps: Tap[] = near.flatMap(({ hit }) => (hit && 'mark' in hit ? [hit] : []))
  const named = near.find(({ hit, drawn }) => drawn && hit && 'room' in hit)?.hit
  if (named && 'room' in named) taps.push(named)
  else {
    const surface = floors.flatMap(({ layer, scene }): Tap[] => {
      const room = scene.storey === '5' ? null : layer.room(x, y)
      return room && scene.storey !== '5'
        ? [{ room, storey: scene.storey, unlisted: !!scene.rooms.get(room)?.unlisted }]
        : []
    })
    // Without walls of their own on the drawing, rooms are only points, and several can be in reach.
    taps.push(
      ...(surface.length ? surface.slice(0, 1) : near.flatMap(({ hit }) => (hit && 'room' in hit ? [hit] : []))),
    )
  }
  // Something with a name over the area does not hide it here.
  const area = areaAt(
    hits.filter((h) => h.area),
    point,
  )
  if (area) taps.push({ area })
  return taps
}
