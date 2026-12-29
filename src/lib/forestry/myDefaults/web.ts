/**
 * One planner's defaults (`defaults.ts`) as every forestry tool in this browser reads them, under
 * `pgmaps-forestry-defaults`. An atom of the web app's registry (`docs/state-atoms.md`, **Stores**).
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { readFailure } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import { appRegistry, useAppAtomSet, useAppAtomValue } from '@/lib/state/web/appRegistry'
import { readAreas, readBounds } from './areas'
import { areaId, centreOf, parseDefaults, type HomeArea, type MyDefaults } from './defaults'

const KEY = 'pgmaps-forestry-defaults'
function kept(): MyDefaults {
  try {
    return parseDefaults(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return parseDefaults(null)
  }
}

export const defaultsAtom = Atom.writable(
  (get): MyDefaults => {
    // Another tab's change is followed, so two open tools never answer from different numbers.
    const follow = (e: StorageEvent) => {
      if (e.key === KEY || e.key === null) get.setSelf(kept())
    }
    window.addEventListener('storage', follow)
    get.addFinalizer(() => window.removeEventListener('storage', follow))
    return kept()
  },
  (ctx, next: MyDefaults) => {
    const value = parseDefaults(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(value))
    } catch {
      // A browser that keeps nothing keeps them for this visit.
    }
    ctx.setSelf(value)
  },
).pipe(Atom.keepAlive, Atom.withLabel('forestry:defaults'))

/** The areas to choose from, read when somebody opens the choice. */
export const areasAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      return yield* Effect.tryPromise({ try: (signal) => readAreas(fetch, signal), catch: readFailure })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('forestry:areas'))

/** Finds where the chosen area is. It outlives the page, so leaving at once still keeps the answer. */
const placeAtom = toolRuntime
  .fn((area: HomeArea) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const bounds = yield* Effect.tryPromise({ try: (signal) => readBounds(area, fetch, signal), catch: readFailure })
      const now = appRegistry.get(defaultsAtom)
      if (now.area && areaId(now.area) === areaId(area))
        appRegistry.set(defaultsAtom, { ...now, area: { ...now.area, bounds } })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('forestry:place'))

/** Make this area the default, or clear it. Without its outline, maps open where they always did. */
export function chooseArea(area: HomeArea | undefined) {
  appRegistry.set(defaultsAtom, { ...appRegistry.get(defaultsAtom), area })
  if (area && !area.bounds) appRegistry.set(placeAtom, area)
}

export const useMyDefaults = () => useAppAtomValue(defaultsAtom)
export const useSetMyDefaults = () => useAppAtomSet(defaultsAtom)
/** The defaults as they stand, for a map or a form that only starts from them. */
export const myDefaults = () => appRegistry.get(defaultsAtom)

/**
 * Where a map with nothing on it yet opens: on the person's area, else where the tool always did.
 * `middle` keeps the tool's own zoom, for a map that reads whatever is in view.
 */
export function openingView(usual: { center: [number, number]; zoom: number }, middle = false) {
  const bounds = myDefaults().area?.bounds
  if (!bounds) return usual
  return middle ? { ...usual, center: centreOf(bounds) } : { bounds, fitBoundsOptions: { padding: 24 } }
}
