import { skiMaps } from './skiDestinations'
import type { ForestZone } from './rideForest'
import type { TerrainBand } from './terrainOptions'
/**
 * A hill with a route planner and a ride (`docs/ski-hills.md`, **Making a hill rideable**).
 * - `package`: its ride package, the folder under `vendor/hart-ski-hill/public/hills/` that `loadHill` reads.
 * - `forest`: the zone its package names (`forest.zone` in its `hill.json`; `rideScene.test.ts` holds the two equal), here
 *   so an engine can be told which trees are coming before the package is read (`rideWarmScene`).
 */
export type RideEntry = { package: string; forest: ForestZone; groundSpacingM: number }

/** The hills on the page. `build_hills.py`, `build_forest.py`, `build_horizon.py`, `build_summer.py` and `build_trail_map.py` build their files and `read_report.py` the resort's report, in `scripts/ski-hills`. */
const assets = import.meta.glob<string>(
  ['./data/*.json', './data/*-cover.webp', './data/*-trees.bin', './data/*-trail-map*.webp', './data/*-land.bin'],
  {
    query: '?url',
    import: 'default',
    eager: true,
  },
)
function required(file: string) {
  const url = assets['./data/' + file]
  if (!url) throw Error('Missing ski asset ' + file)
  return url
}

export const SKI_MAPS = Object.values(skiMaps).map((hill) => ({
  ...hill,
  url: required(hill.id + '.json'),
  coverUrl: required(hill.id + '-cover.webp'),
  treesUrl: required(hill.id + '-trees.bin'),
  /** When each run and lift is in the sun (`sunHours.ts`). */
  horizonUrl: required(hill.id + '-horizon.json'),
  /** The painted trail map: where everything falls on it, and its pictures by file name (`trailMap.ts`). */
  trailMapUrl: required(hill.id + '-trail-map.json'),
  /** The hill in summer (`summer.ts`): its trails, and the same painted map with the snow gone. */
  summerUrl: required(hill.id + '-summer.json'),
  summerTrailMapUrl: required(hill.id + '-trail-map-summer.json'),
  /** The mountains for 50 km round, for the poster's horizon. */
  landUrl: required(hill.id + '-land.bin'),
  reportUrl: assets['./data/' + hill.id + '-report.json'] ?? null,
})) satisfies ReadonlyArray<{ ride: RideEntry | null; terrainBand: TerrainBand }>

/** Only the downhill maps have a router and a Field ride package. */
export const HILLS = SKI_MAPS.filter((hill) => hill.ride !== null)

export const trailPictureUrl = required

export type HillId = (typeof HILLS)[number]['id']

export const hillById = (id: string | null) => (id === null ? HILLS[0] : SKI_MAPS.find((hill) => hill.id === id))
