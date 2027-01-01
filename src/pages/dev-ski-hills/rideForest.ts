/**
 * What an engine is told of a ride's trees before its hill is read. Kept apart from `rideScene.ts`, which is loaded with
 * the game. The species table is the game's (`FOREST_ZONES`, `src/hill/forestZones.ts` there), and so is each tree's
 * species: a hill's package names its forest, and both pictures draw the tree the game reads. DOM-free.
 */

import { FOREST_ZONES, type ForestZone } from '@hart-ski-hill'
import type { WarmScene } from '@/lib/engines/liveScene'

export type { ForestZone }

/** What an engine started early is told of the ride to come (`warmEngineWorker`). A hint: the scene's trees are the package's. */
export function rideWarmScene(forest: ForestZone): WarmScene {
  const listed = (young: boolean) => [
    ...new Set(
      FOREST_ZONES[forest]
        .filter((size) => (size.young === true) === young)
        .flatMap(({ species }) => species.map(([id]) => id)),
    ),
  ]
  return { live: true, species: listed(false), youngSpecies: listed(true) }
}
