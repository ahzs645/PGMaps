import { joinLines, moveVertex, splitLine } from '../routeTools/edit'
import { segmentMetres, type LngLat } from '../routeTools/geometry'
import { buildSnapNetwork, snapToNetwork, planLeg, STRAIGHT_LEG_LABEL } from '../routeTools/snapping'
import { itemLabel, MAX_TITLE_LENGTH, type LibraryItem, type LibraryContent } from './model'
import { restrictedReturn } from './trailItems'
import { draftLimit, draftTrail, type DraftKind } from './trailDraft'
import { itemLine } from './stats'
import type { LibraryStore } from './store'

export function referenceLine(item: LibraryItem) {
  if (restrictedReturn(item)) return
  return itemLine(item)?.points
}

/** Stay on a selected saved line. No implicit bridge, reversal or straight fallback. */
export function editAgainst(
  points: LngLat[],
  ref: LibraryItem,
  mode: 'join' | 'snap' | 'leg',
  index: number,
  kind: DraftKind,
) {
  const path = referenceLine(ref)
  if (!path || !points.length) throw Error('Choose an unrestricted line.')
  const end = points[points.length - 1]
  let next: LngLat[]
  if (mode === 'join') {
    if (segmentMetres(end, path[0]) > 2) throw Error('The start of the saved line must meet the draft end within 2 m.')
    next = joinLines(points, [end, ...path.slice(1)])
  } else {
    const network = buildSnapNetwork([{ path, name: itemLabel(ref), direction: 0 }])
    if (mode === 'snap') {
      const snap = points[index] && snapToNetwork(network, points[index], 50)
      if (!snap) throw Error('Choose a point within 50 m of the saved trail.')
      next = moveVertex(points, index, snap.point)
    } else {
      if (!points[index - 1] || !points[index]) throw Error('Select the end point of the leg.')
      const leg = planLeg(network, points[index - 1], points[index], 50)
      if (!leg.onNetwork) throw Error(STRAIGHT_LEG_LABEL + '. Both points must be within 50 m of a connected path.')
      next = [...points.slice(0, index - 1), ...leg.path, ...points.slice(index + 1)]
    }
  }
  if (next.length > draftLimit(kind)) throw Error('The result would exceed the point limit. Split first.')
  return next
}

export async function splitDraft(
  store: LibraryStore,
  points: LngLat[],
  index: number,
  name: string,
  notes: string,
  original?: LibraryContent,
) {
  const pair = splitLine(points, index)
  if (!pair || !name.trim()) throw Error('Name the trail and select an interior point to split.')
  const inputs = pair.map((part, i) => {
    const route = draftTrail(
      'Path',
      part,
      name.trim().slice(0, MAX_TITLE_LENGTH - 5) + ' · ' + (i + 1),
      notes,
      original,
    )
    if (!route) throw Error('Both parts need a valid path.')
    return route
  })
  await store.save(inputs, { dedupe: true })
  return 'Both sections are in your library. The draft is unchanged.'
}
