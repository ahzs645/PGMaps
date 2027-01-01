/**
 * The flood tab's read (`docs/state-atoms.md`, **Async reads**). Portable.
 *
 * The RFC layer shown (`floodModeAtom`) and the tab being open start a read of that layer's stations
 * and the snow basins; changing the layer or leaving the tab interrupts it, which aborts its
 * requests, as the hook's `AbortController` did. What the last read found stays shown
 * (`floodShownAtom`) while the next is read, and after a failure, as before.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import {
  readFloodStations,
  type FloodBasinCollection,
  type FloodPointMode,
  type FloodStationFeature,
} from '../floodData'
import { failureMessage, miscTabAtom, pgDataReadsAtom } from './reads'

export const floodModeAtom = Atom.make<FloodPointMode>('current').pipe(
  Atom.keepAlive,
  Atom.withLabel('pgdata:flood-mode'),
)

export interface FloodShown {
  stations: FloodStationFeature[]
  basins: FloodBasinCollection
}

export const floodShownAtom = Atom.make<FloodShown>({
  stations: [],
  basins: { type: 'FeatureCollection', features: [] },
}).pipe(Atom.keepAlive, Atom.withLabel('pgdata:flood-shown'))

const floodActiveAtom = Atom.make((get) => get(miscTabAtom) === 'flood').pipe(Atom.withLabel('pgdata:flood-active'))

/** `true` once the open tab's layer is read; `false` while the tab is closed. */
export const floodReadAtom = toolRuntime
  .atom((get) => {
    if (!get(floodActiveAtom)) return Effect.succeed(false)
    const mode = get(floodModeAtom)
    const reads = get(pgDataReadsAtom)
    return Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const [stations, basins] = yield* Effect.tryPromise({
        try: (signal) =>
          Promise.all([readFloodStations(fetch, mode, reads.rfcRoot, signal), reads.floodBasins(signal)]),
        catch: failureMessage('Unable to load BC RFC flood data'),
      })
      get.set(floodShownAtom, { stations, basins })
      return true
    })
  })
  .pipe(Atom.withLabel('pgdata:flood-read'))
