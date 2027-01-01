import { hierarchy, treemap, treemapSquarify } from 'd3'
import { median } from '@/lib/median'
import type { StatPlace } from '../campusStatsTypes'
import { roomId, type Reached } from '../campusStatsView'

/** Count each room once under the quickest destination already chosen by the map. */
export function destinationShares(rooms: readonly Reached[]) {
  const byPlace = new Map<string, { place: StatPlace; walks: Reached[] }>()
  for (const walk of rooms) {
    if (!walk.nearest) continue
    const id = roomId(walk.nearest)
    const group = byPlace.get(id)
    if (group) group.walks.push(walk)
    else byPlace.set(id, { place: walk.nearest, walks: [walk] })
  }
  const rows = Array.from(byPlace, ([id, { place, walks }]) => ({
    id,
    place,
    count: walks.length,
    median: median(walks.map((w) => w.metres))!,
    otherFloors: walks.filter((w) => w.room.storey !== place.storey).length,
    furthest: walks.reduce((a, b) => (a.metres >= b.metres ? a : b)),
  })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id))

  // The smallest number of destinations accounting for at least half the rooms with a route.
  const total = rows.reduce((sum, row) => sum + row.count, 0)
  let places = 0
  let covered = 0
  while (covered < total / 2) covered += rows[places++].count
  return { rows, total, places, covered }
}

export type Destination = ReturnType<typeof destinationShares>['rows'][number]

/** Lay out the areas before drawing borders so each room has the same weight, even on a phone. */
export function shareTiles(rows: readonly Destination[], width: number, height: number) {
  if (!rows.length || width <= 0 || height <= 0) return []
  const root = hierarchy<Destination | null>(null, (row) => (row ? undefined : rows)).sum((row) => row?.count ?? 0)
  const layout = treemap<Destination | null>().tile(treemapSquarify.ratio(1)).size([width, height])
  return layout(root)
    .leaves()
    .map(({ data, x0, y0, x1, y1 }) => ({
      row: data!,
      x: x0,
      y: y0,
      w: x1 - x0,
      h: y1 - y0,
    }))
}
