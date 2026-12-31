/**
 * A planned ski route and the personal library (docs/library-and-sharing.md), as `planLibrary.ts`
 * is for the outdoors plan: the route the planner found, saved as a library route. The hill rides
 * as a tag, so the library can list a hill's routes. Pure: no DOM, no storage.
 */
import type { LibraryItemInput } from '@/lib/library/model'

const source = {
  name: 'Ski hills route planner',
  attribution: 'Runs and lifts from OpenStreetMap contributors (ODbL)',
}

export function skiRouteItem({
  hill,
  hillId,
  start,
  finish,
  line,
  colour,
}: {
  /** The hill's name, as the page shows it. */
  hill: string
  hillId: string
  start: string
  finish: string
  /** The route on the map, `[lng, lat]` or `[lng, lat, height]`; a route keeps no heights in the library. */
  line: ReadonlyArray<readonly number[]>
  colour?: string
}): LibraryItemInput {
  return {
    kind: 'route',
    title: `${hill}: ${start} to ${finish}`,
    notes: 'By run and lift. Not for finding your way on the mountain.',
    tags: ['ski', hillId],
    geometry: { type: 'LineString', coordinates: line.map(([lng, lat]) => [lng, lat]) },
    ...(colour ? { colour } : {}),
    source,
  }
}
