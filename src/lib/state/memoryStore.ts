/**
 * `LocalStore` held in memory: a test's default, and what a platform without IndexedDB can start
 * from. Values are kept as given, not cloned. Portable.
 */
import * as Effect from 'effect/Effect'
import type { KeptRecords, StorePlace } from './services'

/** A store of stores: each place (database and store) has its own map, shared by every `open` of it. */
export function memoryStore(): {
  open: (place: StorePlace) => KeptRecords
  contents: (place: StorePlace) => Map<string, unknown>
} {
  const maps = new Map<string, Map<string, unknown>>()
  const contents = (place: StorePlace) => {
    const name = `${place.database}/${place.store}`
    let map = maps.get(name)
    if (!map) maps.set(name, (map = new Map()))
    return map
  }
  return {
    contents,
    open: (place) => {
      const map = contents(place)
      return {
        get: <A>(key: string) => Effect.sync(() => map.get(key) as A | undefined),
        set: (key, value) => Effect.sync(() => void map.set(key, value)),
        remove: (key) => Effect.sync(() => void map.delete(key)),
        keys: Effect.sync(() => [...map.keys()]),
      }
    },
  }
}
