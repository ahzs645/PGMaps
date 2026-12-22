/**
 * What the trees on a rideable hill are drawn as. Kept apart from `rideScene.ts`, which is loaded with the game, so the
 * page can tell an engine which trees are coming before the hill is read. DOM-free.
 */

import type { WarmScene } from '@/lib/engines/liveScene'
import type { PackageSpeciesId } from '@/lib/engines/packageSpecies'

/** A biogeoclimatic zone a rideable hill can stand in (`RideEntry.forest` in `hills.ts`). */
export type RideForestZone = 'SBS' | 'ICH'

type SpeciesShare = readonly [PackageSpeciesId, number]
type SizeClass = { below: number; young?: true; species: readonly SpeciesShare[] }

/**
 * The species a hill's trees are drawn as, by height, for each forest a hill can name. The survey gives a tree's height
 * and place, not its species, so these are shares drawn by a fixed roll for each tree.
 *
 * `SBS`, the Sub-Boreal Spruce zone round Prince George: hybrid white spruce and subalpine fir lead, lodgepole pine
 * on drier ground, some Douglas-fir among the tallest on warm slopes, paper birch scattered (PGMaps' regional mix for
 * the area, `DEFAULT_SPECIES_MIX` in `forest.ts`: spruce 37%, fir 17%, aspen 21%, birch 13%, Douglas-fir 6%, pine
 * 6%). Two departures, both for a ski hill in winter: trembling aspen is left out, as the engines draw it in leaf,
 * and birch is held to a few in a hundred, as the ride's own picture draws it (bare). Short trees are regeneration
 * under the canopy, shade-tolerant fir and spruce, drawn young (crowns to the ground).
 */
export const RIDE_FORESTS: Record<RideForestZone, readonly SizeClass[]> = {
  SBS: [
    {
      below: 5,
      young: true,
      species: [
        ['fir', 0.6],
        ['spruce', 0.4],
      ],
    },
    {
      below: 15,
      species: [
        ['fir', 0.4],
        ['spruce', 0.4],
        ['pine', 0.12],
        ['birch', 0.08],
      ],
    },
    {
      below: Infinity,
      species: [
        ['spruce', 0.55],
        ['fir', 0.2],
        ['pine', 0.15],
        ['douglasFir', 0.05],
        ['birch', 0.05],
      ],
    },
  ],
  /*
   * `ICH`, the Interior Cedar–Hemlock zone of the Columbia Mountains (Revelstoke), as a reading of the zone, not
   * surveyed: western redcedar and western hemlock lead the tall forest, with Engelmann spruce and subalpine fir,
   * which take over towards the subalpine (ESSF) above, so they lead the short and young trees here; Douglas-fir and
   * western larch on warm slopes, birch a few in a hundred.
   */
  ICH: [
    {
      below: 5,
      young: true,
      species: [
        ['fir', 0.5],
        ['spruce', 0.3],
        ['hemlock', 0.2],
      ],
    },
    {
      below: 15,
      species: [
        ['fir', 0.3],
        ['spruce', 0.25],
        ['hemlock', 0.25],
        ['westernRedcedar', 0.15],
        ['birch', 0.05],
      ],
    },
    {
      below: Infinity,
      species: [
        ['westernRedcedar', 0.3],
        ['hemlock', 0.3],
        ['spruce', 0.2],
        ['fir', 0.1],
        ['douglasFir', 0.05],
        ['westernLarch', 0.03],
        ['birch', 0.02],
      ],
    },
  ],
}

/** What an engine started early is told of the ride to come (`warmEngineWorker`). */
export function rideWarmScene(forest: RideForestZone): WarmScene {
  const listed = (young: boolean) => [
    ...new Set(
      RIDE_FORESTS[forest]
        .filter((size) => (size.young === true) === young)
        .flatMap(({ species }) => species.map(([id]) => id)),
    ),
  ]
  return { live: true, species: listed(false), youngSpecies: listed(true) }
}
