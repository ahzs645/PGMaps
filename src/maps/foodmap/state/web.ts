/**
 * The food inspection records' web bindings (`docs/state-atoms.md`, **Portable atoms and their
 * bindings**): the files' addresses resolved for this deploy, given through `ToolState`, and the
 * hook the Food map, the explorer and the score builder read the records with.
 */
import { useAtomValue } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import { notAsked } from '@/lib/state/reads'
import { causeMessage } from '@/lib/state/results'
import { useMemo } from 'react'
import { useRefresh } from '@/lib/state/web/hooks'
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
const notAskedAtom = notAsked<Restaurant[], RestaurantReadFailure>('foodmap:restaurants-not-asked')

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
  const reload = useRefresh(restaurantReadAtom)
  const restaurants = AsyncResult.isSuccess(result) ? result.value : kept
  const stats = useMemo(() => restaurantStats(restaurants), [restaurants])
  return {
    restaurants,
    loading: enabled && (AsyncResult.isInitial(result) || result.waiting),
    error: enabled && AsyncResult.isFailure(result) ? causeMessage(result.cause) : null,
    stats,
    reload,
  }
}
