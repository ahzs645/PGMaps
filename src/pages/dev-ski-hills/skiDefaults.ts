import { type LookId, type ReliefId } from './looks'

/**
 * What a ski hill opens with before a person has chosen anything, on the website and in PGMaps Field alike. Change a
 * default here and both follow; `terrainOptions.ts` holds the map options' defaults and `rideEngines.ts` the ride's.
 * No DOM access.
 */
export const SKI_DEFAULTS = {
  nordicColour: 'groomed',
  satellite: false,
  /** The single trees in 3D: the mapped woods read better as a trail map, and draw faster. */
  trees: false,
  avalanche: false,
  /** Chairs, cabins and bars going round on the lifts. The website only: Field has the lines and stations. */
  movingLifts: true,
  /** Made-up skiers coming down the runs, on the map in 3D. Off: they hide the runs on a big hill. The website only. */
  skiers: false,
  /** Named peaks, and on the painted trail map the towns too. The website only. */
  places: true,
  /** The lamp posts read off an air photo. The website only: Field has them in the ride. */
  floodlights: true,
  /** Snow falling over the map, for show. The website only. */
  snowfall: false,
  /** The map follows the theme until a look is chosen; Field draws the same two. */
  look: { light: 'winter', dark: 'night' } as const satisfies Record<string, LookId>,
  relief: 'normal' as ReliefId,
} as const
