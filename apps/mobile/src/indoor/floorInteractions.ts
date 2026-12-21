import { mercator } from '@/pages/dev-indoor-maps/mercator'
import { storeyElevation, storeyName, venueOf } from '@/pages/dev-indoor-maps/mapFloors'
import { distanceTo, mapScale, NEAR_ROUTE } from '@/pages/dev-indoor-maps/roomLabels'
import { drawingColours } from '@/pages/dev-indoor-maps/presentation'
import type { Level, XY } from './model'
import type { NativeFloor, NativeRoute } from './nativeFloor'

/** Native hit testing has already intersected the pitched, extruded shapes.
 * As on the web, pick a visible label before a room, then the closest
 * anchor on a shared suite. Unlisted areas cannot become route endpoints. */
export function floorPick(floor: NativeFloor, features: readonly Pick<GeoJSON.Feature, 'properties'>[], at: XY) {
  const hits = features.flatMap(({ properties }) => {
    const id = properties?.id
    if (typeof id !== 'string') return []
    const anchor = floor.anchors[id] ?? floor.unlisted[id]?.at
    if (!anchor) return []
    const [x, y] = anchor
    return [
      {
        id,
        rank: properties?.kind === 'label' ? 2 : properties?.kind === 'room' ? 1 : 0,
        distance: Math.hypot((at[0] - x) * Math.cos((y * Math.PI) / 180), at[1] - y),
      },
    ]
  })
  return hits.sort((a, b) => b.rank - a.rank || a.distance - b.distance)[0]?.id
}

/** Filter once per route or level. Native symbol collision and zoom gates
 * continue to run during gestures without sending camera frames to JS. */
export function nearbyRooms(floor: NativeFloor, route: NativeRoute) {
  const paths = route.lines.filter((line) => line.level === floor.level).map(({ path }) => path.map((p) => mercator(p)))
  const reach = (NEAR_ROUTE * mapScale(0, floor.bounds[1])) / 512
  return Object.entries(floor.anchors).flatMap(([id, at]) => {
    const [x, y] = mercator(at)
    return paths.some((line) => distanceTo(line, x, y) <= reach) ? [id] : []
  })
}

type RouteBadge = { key: string; at: XY; label: string; colour: string; go?: Level; transfer?: boolean }

/** Transfer and endpoint labels stay in the current building's coordinate
 * frame. A line in a second building must never span the outdoor leg. */
export function routeBadges(level: Level, route: NativeRoute) {
  const badges: RouteBadge[] = []
  const here = venueOf(level)
  for (const key of ['start', 'end'] as const) {
    const line = route[key]
    if (!line?.path.length || venueOf(line.level) !== here) continue
    const name = key === 'start' ? 'A' : 'B'
    const at = key === 'start' ? line.path[0] : line.path.at(-1)!
    const go = level === line.level ? undefined : line.level
    badges.push({ key, at, go, label: go ? name + ' · ' + storeyName(go) : name, colour: drawingColours[key] })
  }
  route.lines.forEach(({ level: current, path }, i) => {
    if (current !== level || !path.length) return
    for (const direction of [-1, 1]) {
      const go = route.lines[i + direction]?.level
      if (!go || go === level || venueOf(go) !== here) continue
      const up = storeyElevation(go) > storeyElevation(level)
      badges.push({
        key: 'transfer-' + i + '-' + direction,
        at: direction > 0 ? path.at(-1)! : path[0],
        label: (up ? '↑ ' : '↓ ') + (direction > 0 ? 'To ' : 'From ') + storeyName(go),
        go,
        transfer: true,
        colour: drawingColours.lift,
      })
    }
  })
  return badges
}
