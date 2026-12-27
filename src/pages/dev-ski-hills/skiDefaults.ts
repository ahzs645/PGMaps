import { LOOK_IDS, type LookId, type ReliefId } from './looks'

/**
 * What a ski hill opens with before a person has chosen anything, on the website and in PGMaps Field alike. Change a
 * default here and both follow; `terrainOptions.ts` holds the map options' defaults and `rideEngines.ts` the ride's.
 * No DOM access.
 */
export const SKI_DEFAULTS = {
  satellite: false,
  /** The single trees in 3D: the mapped woods read better as a trail map, and draw faster. */
  trees: false,
  avalanche: false,
  look: LOOK_IDS[0] as LookId,
  relief: 'normal' as ReliefId,
} as const
