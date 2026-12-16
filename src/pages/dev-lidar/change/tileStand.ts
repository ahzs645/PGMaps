import { assignCrownReturns } from '@/lib/forestry/crownAssignment'
import { crownEvidence, higherReturns } from '@/lib/forestry/crownEvidence'
import { measureCrowns, surveyCrowns } from '@/lib/forestry/crowns'
import { dotColor, type Crown } from '@/lib/forestry/forestScene'
import type { Flight, Scan, Tile, View } from './surveys'

/** Simulated cut, centred on the current tile. Retain crowns whose stems lie outside. */
export function inHarvest(east: number, north: number) {
  return Math.abs(east) < 50 && Math.abs(north) < 50
}

const treatments = new WeakMap<Crown[], Crown[]>()
const evidence = new WeakMap<Crown[], ReturnType<typeof crownEvidence>>()

const reviewed = new WeakMap<Scan, ReturnType<typeof measureCrowns>>()
export function modelFor(scan: Scan, key: NonNullable<View['crowns']>) {
  if (key !== 'reviewed') return surveyCrowns(scan)[key]
  if (!scan.review) return surveyCrowns(scan).asymmetric
  let model = reviewed.get(scan)
  if (!model) {
    model = measureCrowns(scan.canopy, scan.review.trees)
    reviewed.set(scan, model)
  }
  return model
}
const assignments = new WeakMap<Crown[], ReturnType<typeof assignCrownReturns>>()

/** Use one set of local stems for the draw, the measurements and the legend. */
export function tileStand(scan: Scan, view: View) {
  const key = view.crowns ?? (view.surface === 'landscape' ? 'asymmetric' : 'fitted')
  const model = modelFor(scan, key)
  const original = model.trees
  let trees = original
  if (view.harvest && view.surface === 'landscape') {
    trees = treatments.get(original) ?? original.filter(([x, y]) => !inHarvest(x, y))
    treatments.set(original, trees)
  }
  return {
    trees,
    removed: original.length - trees.length,
    assignment() {
      if (trees === scan.review?.trees && scan.review.assignment) return scan.review.assignment
      let result = assignments.get(trees)
      if (!result) {
        result = assignCrownReturns(trees, scan.points, Math.sqrt(scan.canopy.length))
        assignments.set(trees, result)
      }
      return result
    },
    evidence() {
      let result = evidence.get(trees)
      if (!result) {
        result = crownEvidence(trees, scan.points, Math.sqrt(scan.canopy.length))
        evidence.set(trees, result)
      }
      return result
    },
  }
}

/** One owner for every stem location, even at the edge of a study tile. */
export function insideTile(east: number, north: number) {
  return east >= -100 && east < 100 && north >= -100 && north < 100
}

export type Inspection = 'returns' | 'crowns' | 'change' | 'owners'
export const missedColor: typeof dotColor = [255, 165, 40]
export const neutralColor: typeof dotColor = [164, 167, 180]
export const changeColors: [typeof dotColor, typeof dotColor] = [
  [255, 102, 70],
  [55, 239, 212],
]
const changes = new WeakMap<Tile, ReturnType<typeof higherReturns>[]>()
export function heightComparison(tile: Tile, flight: Flight) {
  let pair = changes.get(tile)
  if (!pair) {
    pair = tile.scans.map((scan, i) => higherReturns(scan.points, scan.canopy, tile.scans[1 - i].canopy))
    changes.set(tile, pair)
  }
  return pair[flight]
}
export const addedColor: typeof dotColor = [255, 255, 255]
const ownerColors: (typeof dotColor)[] = [
  [48, 233, 235],
  [254, 179, 55],
  [198, 152, 255],
  [93, 238, 124],
  [255, 117, 144],
  [113, 172, 255],
  [244, 233, 91],
]
export function returnStyle(tile: Tile, view: View, mode: Inspection) {
  if (mode === 'returns') return
  if (mode === 'owners') {
    const scan = tile.scans[view.flight]
    const stand = tileStand(scan, view)
    const { owner } = stand.assignment()
    const added = new Set(view.crowns === 'reviewed' ? scan.review?.additions.values() : [])
    const colors = stand.trees.map((t, i) => (added.has(t) ? addedColor : ownerColors[i % ownerColors.length]))
    return (i: number) => colors[owner[i]] ?? neutralColor
  }
  if (mode === 'change') {
    const { higher } = heightComparison(tile, view.flight)
    return (i: number) => (higher[i] ? changeColors[view.flight] : neutralColor)
  }
  const { matched } = tileStand(tile.scans[view.flight], view).evidence()
  return (i: number, height: number) => (height <= 5 ? neutralColor : matched[i] ? dotColor : missedColor)
}
