import * as Effect from 'effect/Effect'
import { readFailure, readFamily } from '@/lib/state/reads'
import { DataFiles } from '@/lib/state/services'
import type { CityData } from '../sceneData'
import type { Relief } from '../cityModel'
import { withAmenities } from '../amenities'
import { optionalFixtures } from '../fixtures'
import { optionalParcelYears } from '../parcelYears'
import { readCompletions } from '../completions'

/** A fixed 8 × 8 km scene. The sheets share a frame and cannot be combined across editions with different extents. */
export function checkSheets(data: CityData, grid: Relief) {
  const edge = ((grid.side - 1) * grid.spacing) / 2
  if (
    grid.origin[0] !== data.origin[0] ||
    grid.origin[1] !== data.origin[1] ||
    grid.side < 2 ||
    !(grid.spacing > 0) ||
    !Number.isInteger(grid.side) ||
    data.bounds.join() !== [-edge, -edge, edge, edge].join() ||
    grid.elevations.length !== grid.side * grid.side ||
    !grid.elevations.every(Number.isFinite) ||
    (grid.horizon !== undefined &&
      (!grid.horizon.elevations.every(Number.isFinite) ||
        grid.horizon.origin.join() !== grid.origin.join() ||
        grid.horizon.elevations.length !== grid.horizon.side ** 2 ||
        grid.horizon.spacing * (grid.horizon.side - 1) <= edge * 2)) ||
    !data.buildings.length ||
    !data.flood?.length ||
    !data.flood.every(
      (p) =>
        p.at?.length === 2 &&
        p.at.every(Number.isFinite) &&
        p.rings?.length &&
        Number.isFinite(p.riverHa) &&
        p.riverHa >= 0 &&
        Number.isSafeInteger(p.labels) &&
        p.labels >= 0 &&
        p.labels <= data.buildings.length,
    ) ||
    !data.addresses?.length ||
    !data.mains.length
  ) {
    throw new Error('The city and terrain files do not match. Please reload the scene.')
  }
  return { data, grid }
}

export const citySceneRead = readFamily(
  'corridor:city-scene',
  ({
    city,
    terrain,
    amenities,
    fixtures,
    years,
    completions,
  }: {
    city: string
    terrain: string
    amenities: string
    fixtures: string
    years: string
    completions: string
  }) =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const [data, grid, extra, surface, matches, permits] = await Promise.all([
            files.json<CityData>(city, signal),
            files.json<Relief>(terrain, signal),
            files.json<unknown>(amenities, signal),
            files.json<unknown>(fixtures, signal).catch(() => undefined),
            files.json<unknown>(years, signal).catch(() => undefined),
            files.json<unknown>(completions, signal).catch(() => undefined),
          ])
          const outlines = optionalParcelYears(data, matches)
          return checkSheets(
            {
              ...withAmenities(outlines, extra),
              fixtures: optionalFixtures(data, surface),
              completions: readCompletions(data, permits) ?? undefined,
            },
            grid,
          )
        },
        catch: readFailure,
      })
    }),
)
