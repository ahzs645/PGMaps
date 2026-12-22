/**
 * Which drawn trees stand dead in a recent burn (View options, Trees, *Burnt stands*): the road view's own picture of
 * what a scene package calls burnt ground (`sceneCover.ts`, cover 7), read from the same perimeters over the same
 * twenty years. DOM-free and network-free.
 *
 * It marks a tree dead (`TreeInstance.state`, which the shared tree record reads, `treeSets.ts`) and draws it so by a
 * colour alone, `TreeInstance.tint`: the dead tree covers the pixels the live one would, so screening and every number
 * are unchanged. A perimeter is the fire's outer edge and holds unburnt islands nobody has mapped, so this shows the
 * most that can have burnt.
 */
import type { TreeInstance } from './forest'
import { BURNT_RECENT_YEARS, boxedPolygonLookup, type SceneFire } from './sceneCover'

/** Weathered dead wood, 0–1 RGB: the bare snag's grey-brown (`src/lib/forestry/treeLayer.ts`). */
export const BURNT_TINT = [119 / 255, 103 / 255, 88 / 255] as const

/** The most a seedling puts on in a year on good BC ground, metres. */
const REGROWTH_METERS_PER_YEAR = 0.5

export type BurntStands = (tree: TreeInstance) => boolean

/**
 * The trees fire killed, among those standing in `box` in `year`. The inventory may already describe the stand that
 * came up since: a tree no taller than could have grown from seed after the fire is that new stand, alive. Null when
 * no fire of the last twenty years reaches the box.
 */
export function burntStands(
  fires: readonly SceneFire[],
  box: [number, number, number, number],
  year: number,
): BurntStands | null {
  const recent = fires
    .filter((fire) => fire.year <= year && year - fire.year < BURNT_RECENT_YEARS)
    .sort((a, b) => b.year - a.year)
  if (!recent.length) return null
  const fireAt = boxedPolygonLookup(
    recent.map((fire) => fire.geometry),
    box,
  )
  return (tree) => {
    const at = fireAt(tree.lng, tree.lat)
    return at >= 0 && tree.heightMeters > (year - recent[at].year + 1) * REGROWTH_METERS_PER_YEAR
  }
}

/** A patch as it is drawn: the same stems, the burnt ones marked dead and in dead wood. The patch itself when none burnt. */
export function withBurntStands(trees: TreeInstance[], burnt: BurntStands | null): TreeInstance[] {
  if (!burnt) return trees
  let any = false
  const drawn = trees.map((tree) => {
    if (!burnt(tree)) return tree
    any = true
    // A treatment colour is asked for by name and stays readable.
    return { ...tree, state: 'dead' as const, tint: tree.tint ?? BURNT_TINT }
  })
  return any ? drawn : trees
}
