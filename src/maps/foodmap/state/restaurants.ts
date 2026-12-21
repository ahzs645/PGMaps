/**
 * The food inspection records as atoms (`docs/state-atoms.md`, **Async reads**). The read starts
 * when a page first reads `restaurantReadAtom` and is kept for the registry's life, as the hook's
 * `useState` kept it for the page's; leaving the page (the registry disposed) aborts a read still
 * going. The Food map, the explorer and the score builder each read it in their own registry.
 * Portable: the files' addresses come from `restaurantSourcesAtom`, which the browser's bindings
 * (`state/web.ts`) give resolved with `withBase`.
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import { loadRestaurants, RESTAURANT_SOURCE_PATHS, type RestaurantSources } from '../restaurantData'
import type { Restaurant } from '../types'

/** Where the four files are read from. */
export const restaurantSourcesAtom = Atom.make<RestaurantSources>(RESTAURANT_SOURCE_PATHS).pipe(
  Atom.keepAlive,
  Atom.withLabel('foodmap:restaurant-sources'),
)

/** The records the last read that finished found: what a page that stopped asking still shows. */
export const keptRestaurantsAtom = Atom.make<Restaurant[]>([]).pipe(
  Atom.keepAlive,
  Atom.withLabel('foodmap:kept-restaurants'),
)

export class RestaurantReadFailure extends Data.TaggedError('RestaurantReadFailure')<{ readonly message: string }> {}

/** The read: the records merged with their classifications and places, or why they could not be read. */
export const restaurantReadAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const sources = get(restaurantSourcesAtom)
      const restaurants = yield* Effect.tryPromise({
        try: (signal) => loadRestaurants(fetch, sources, signal),
        catch: (e) => new RestaurantReadFailure({ message: e instanceof Error ? e.message : String(e) }),
      })
      get.set(keptRestaurantsAtom, restaurants)
      return restaurants
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('foodmap:restaurant-read'))
