/**
 * Whether CCISS's own tile server has a selection's tiles, as atoms (`docs/state-atoms.md`, **Async
 * reads**). The page writes what it wants checked into `publishedTilesAskAtom` (nothing while the
 * tiles are not shown); `publishedTilesCheckAtom` asks the tile server, and a newer ask interrupts
 * the older, whose request is aborted. Portable: the request goes through the `Fetch` service.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'

/** A check: the tile set and which try this is (Retry asks again). */
export interface PublishedTilesAsk {
  tileId: string
  attempt: number
}

/** A check's answer, with the ask it answers. */
export interface PublishedTilesStatus extends PublishedTilesAsk {
  available: boolean
}

export const publishedTilesUrl = (tileId: string) => `https://tileserver.thebeczone.ca/data/${tileId}.json`

export const publishedTilesAskAtom = Atom.make<PublishedTilesAsk | null>(null).pipe(
  Atom.keepAlive,
  Atom.withEquality(
    (a: PublishedTilesAsk | null, b: PublishedTilesAsk | null) =>
      a === b || (a !== null && b !== null && a.tileId === b.tileId && a.attempt === b.attempt),
  ),
  Atom.withLabel('cciss:published-tiles-ask'),
)

/** The check for the ask as it stands; `null` while nothing is asked. A failed request reads as not published. */
export const publishedTilesCheckAtom = toolRuntime
  .atom((get) => {
    const ask = get(publishedTilesAskAtom)
    if (!ask) return Effect.succeed<PublishedTilesStatus | null>(null)
    return Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const available = yield* Effect.tryPromise((signal) => fetch(publishedTilesUrl(ask.tileId), { signal })).pipe(
        Effect.map((response) => response.ok),
        Effect.catch(() => Effect.succeed(false)),
      )
      return { ...ask, available } as PublishedTilesStatus | null
    })
  })
  .pipe(Atom.withLabel('cciss:published-tiles-check'))
