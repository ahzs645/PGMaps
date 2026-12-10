/**
 * The food inspection records' web bindings (`docs/state-atoms.md`, **Portable atoms and their
 * bindings**): the files' addresses resolved for this deploy, given through `ToolState`, and the
 * hook the Food map, the explorer and the score builder read the records with.
 */
import { useAtomValue } from '@effect/atom-react'
import * as Cause from 'effect/Cause'
import { AsyncResult, Atom } from 'effect/reactivity'
import { useCallback, useMemo } from 'react'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import { withBase } from '@/lib/dataUrl'
import { RESTAURANT_SOURCE_PATHS, restaurantStats, type RestaurantSources } from '../restaurantData'
import type { Restaurant, RestaurantStats } from '../types'
import {
  keptRestaurantsAtom,
  restaurantReadAtom,
  restaurantSourcesAtom,
  type RestaurantReadFailure,
} from './restaurants'

const resolvedSources: RestaurantSources = {
  restaurants: withBase(RESTAURANT_SOURCE_PATHS.restaurants),
  classifications: withBase(RESTAURANT_SOURCE_PATHS.classifications),
  locationOverrides: withBase(RESTAURANT_SOURCE_PATHS.locationOverrides),
  geocodedLocations: withBase(RESTAURANT_SOURCE_PATHS.geocodedLocations),
}

/** The records' addresses for this deploy, as `ToolState`'s initial values. */
export const restaurantBindings = [[restaurantSourcesAtom, resolvedSources]] as const

/** What a page that is not asking for the records reads in place of the read. */
const notAskedAtom: Atom.Atom<AsyncResult.AsyncResult<Restaurant[], RestaurantReadFailure>> = Atom.make(
  AsyncResult.initial<Restaurant[], RestaurantReadFailure>(),
).pipe(
  Atom.withLabel('foodmap:restaurants-not-asked'),
)

const failureMessage = (cause: Cause.Cause<unknown>): string => {
  const error = Cause.squash(cause)
  return error instanceof Error ? error.message : String(error)
}

/**
 * The records, whether they are being read, why they could not be, and their counts. While
 * `enabled` is false nothing is read and the last records read stay, as before.
 */
export function useRestaurantData(enabled = true): {
  restaurants: Restaurant[]
  loading: boolean
  error: string | null
  stats: RestaurantStats
  reload: () => void
} {
  const result = useAtomValue(enabled ? restaurantReadAtom : notAskedAtom)
  const kept = useAtomValue(keptRestaurantsAtom)
  const registry = useToolRegistry()
  const reload = useCallback(() => registry.refresh(restaurantReadAtom), [registry])
  const restaurants = AsyncResult.isSuccess(result) ? result.value : kept
  const stats = useMemo(() => restaurantStats(restaurants), [restaurants])
  return {
    restaurants,
    loading: enabled && (AsyncResult.isInitial(result) || result.waiting),
    error: enabled && AsyncResult.isFailure(result) ? failureMessage(result.cause) : null,
    stats,
    reload,
  }
}
