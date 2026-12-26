/** The engines that the first-person view asks to draw it, in order, and the light it opens in. */
import type { LiveEngineId } from '@/lib/engines/chooseEngine'
import { lightColours, type Conditions, type PageLight } from '@/lib/engines/conditions'

export const WALK_ENGINES: readonly LiveEngineId[] = ['smartimposter']
export const WALK_OWN_PICTURE = 'PGMaps'
export const WALK_RENDERER_KEY = 'pgmaps-campus-walk-renderer'
export const WALK_CONDITIONS_KEY = 'pgmaps-campus-walk-conditions'
/** A summer morning. */
export const WALK_LIGHT: PageLight = { azimuthDegrees: 140, elevationDegrees: 46, ...lightColours(46, 0.1) }
export const WALK_LIGHT_NAME = 'Summer morning'
export const WALK_CONDITIONS: Conditions = { sun: { kind: 'page' }, weather: 'clear', cloudCover: 0, visibilityKm: 12 }
