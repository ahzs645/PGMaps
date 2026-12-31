/**
 * The engines the ride asks to draw it, in order, and what it needs of them; after them it draws itself
 * (`docs/engine-live-scenes.md`, **Choosing**). Kept apart from `engineRide.ts`, which brings the game, so the page's
 * sidebar can name them.
 */

import type { Conditions } from '@/lib/engines/conditions'

export type RideProgress = { done: number; total: number }

export {
  MESH_ENGINES as RIDE_ENGINES,
  MESH_REQUIREMENTS as RIDE_ENGINE_NEEDS,
  OWN_RENDERER as RIDE_OWN_PICTURE,
} from '@/lib/engines/meshPlayback'
/** Where this browser keeps the person's choice. */
export const RIDE_RENDERER_KEY = 'pgmaps-ski-ride-renderer'

/** What a ride opens in: the sun as it stands over the hill now, a clear sky, the haze the ride always had (12 km). */
export const RIDE_DEFAULT_CONDITIONS: Conditions = {
  sun: { kind: 'now' },
  weather: 'clear',
  cloudCover: 0,
  visibilityKm: 12,
}
/** The ride's own light, as the choice names it. */
export const RIDE_OWN_LIGHT = 'Ride’s own sun'
/** Where this browser keeps the light and weather chosen for the ride. */
export const RIDE_CONDITIONS_KEY = 'pgmaps-ski-ride-conditions'
