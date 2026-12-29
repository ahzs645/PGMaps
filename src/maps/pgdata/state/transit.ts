/**
 * The transit tab's route lines (`docs/state-atoms.md`, **Async reads**). Portable.
 *
 * Read while the transit tab shows them; leaving the tab interrupts a read still going (its request
 * is aborted), and the next visit reads again, as the section's effect did.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles, Fetch } from '@/lib/state/services'
import { TRANSIT_ASSIGNMENTS_PATH, type StopFeed } from '../transit/network'
import { failureMessage, pgDataReadsAtom } from './reads'

export interface RouteFeatureProperties {
  routeId: string
  routeShortName: string
  routeLongName: string
  routeColor: string
  routeTextColor: string
  shapeId: string
  headsigns: string[]
  directions: string[]
  pointCount?: number
  snappedPointCount?: number
}

export type RouteFeatureCollection = GeoJSON.FeatureCollection<GeoJSON.LineString, RouteFeatureProperties>

export const ROUTES_PATH = '/data/transit/prince_george_gtfs_routes.geojson'

export const transitRoutesAtom = toolRuntime
  .atom((get) => {
    const reads = get(pgDataReadsAtom)
    return Effect.gen(function* () {
      const { fetch } = yield* Fetch
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const response = await fetch(reads.url(ROUTES_PATH), { signal })
          if (!response.ok) throw new Error(`Failed to fetch transit routes: ${response.status}`)
          return (await response.json()) as RouteFeatureCollection
        },
        catch: failureMessage('Unable to load transit routes'),
      })
    })
  })
  .pipe(Atom.withLabel('pgdata:transit-routes'))

// A missing schedule still leaves the city stop inventory and route lines usable.
export const transitAssignmentsAtom = toolRuntime
  .atom(() =>
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: (signal) => files.json<StopFeed>(TRANSIT_ASSIGNMENTS_PATH, signal),
        catch: failureMessage('Unable to load transit stop assignments'),
      })
    }),
  )
  .pipe(Atom.withLabel('pgdata:transit-assignments'))
