import { skiDestinations } from './skiDestinations'
import type { RideForestZone } from './rideForest'
import type { TerrainBand } from './terrainOptions'
import hartUrl from './data/hart.json?url'
import revelstokeUrl from './data/revelstoke.json?url'
import revelstokeReportUrl from './data/revelstoke-report.json?url'
import hartCoverUrl from './data/hart-cover.webp?url'
import hartTreesUrl from './data/hart-trees.bin?url'
import revelstokeCoverUrl from './data/revelstoke-cover.webp?url'
import revelstokeTreesUrl from './data/revelstoke-trees.bin?url'

/**
 * A hill with a route planner and a ride (`docs/ski-hills.md`, **Making a hill rideable**).
 * - `package`: its ride package, the folder under `vendor/hart-ski-hill/public/hills/` that `loadHill` reads.
 * - `forest`: its biogeoclimatic zone, which says what species its trees are drawn as by another renderer
 *   (`RIDE_FORESTS` in `rideScene.ts`).
 */
export type RideEntry = { package: string; forest: RideForestZone }

/** The hills on the page. `build_hills.py` and `build_forest.py` build their files and `read_report.py` the resort's report, in `scripts/ski-hills`. */
export const HILLS = [
  {
    ...skiDestinations.revelstoke,
    url: revelstokeUrl,
    coverUrl: revelstokeCoverUrl,
    treesUrl: revelstokeTreesUrl,
    reportUrl: revelstokeReportUrl,
    // The map's tree file holds 48,000 of the 268,498 found (`build_forest.py` prints both): the footnote says so.
    treesShown: 'about one in six of them',
    // Its trail map tells skiers to stay in bounds; past it is backcountry.
    boundarySign: 'not-patrolled',
  },
  {
    ...skiDestinations.hart,
    url: hartUrl,
    coverUrl: hartCoverUrl,
    treesUrl: hartTreesUrl,
    reportUrl: null,
    // Every tree found is in its file.
    treesShown: null,
    boundarySign: 'plain',
  },
] as const satisfies ReadonlyArray<
  Record<string, unknown> & { ride: RideEntry | null; terrainBand: TerrainBand | null }
>

export type BoundarySign = (typeof HILLS)[number]['boundarySign']
export type HillId = (typeof HILLS)[number]['id']

export const hillById = (id: string | null) => HILLS.find((hill) => hill.id === id) ?? HILLS[0]
