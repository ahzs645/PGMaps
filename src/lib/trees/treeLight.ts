/**
 * The light PGMaps' own trees stand in when no sun is given: a drawing convention, not a time of day (a sun this far
 * north is never this high in B.C.). White, with no colour from the sky. DOM-free and network-free.
 */
import type { PageLight } from '@/lib/engines/conditions'

/** Toward it, in the Mercator frame: x east, y south, z up. */
export const FIXED_TREE_SUN: readonly [number, number, number] = [0.4767, -0.3575, 0.8027]

/** The same light in degrees, as a page's own light (`resolveLight`), for an engine drawing the same trees. */
export const FIXED_TREE_LIGHT: PageLight = {
  azimuthDegrees: 53.13,
  elevationDegrees: 53.41,
  sunColour: [1, 1, 1],
  skyColour: [1, 1, 1],
}
