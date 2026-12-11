/**
 * The regional DEM read round the roads (`useRegionalGround.ts`) as atoms (`docs/state-atoms.md`,
 * **What starts a run**). The page mirrors the box its roads need into `regionalAskAtom`, compared by
 * its rounded corners, so a road edit that needs no more ground starts nothing; `regionalLoadAtom`
 * loads it when the ground held does not cover it, past a wider margin so a few edits do not load it
 * again, and a newer box interrupts the read. The ground is loaded for the session only and never
 * stored in the project. Portable: the loader is a capability atom (`state/web.ts`).
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { capabilityAtom, refusing } from '@/lib/state/capability'
import { boxHolds, regionalBox } from '../groundBoxes'
import type { TerrainMetadata, TerrainSource } from '../types'

/** The regional DEM is loaded this far past the roads, so a few edits do not load it again. */
export const REGIONAL_LOAD_MARGIN_M = 1500

/** Reads the regional DEM over a box (`terrain.ts`'s `loadRegionalTerrain` in the browser). */
export interface RegionalLoader {
  load(
    box: readonly number[],
    signal: AbortSignal,
  ): Promise<{ metadata: Pick<TerrainMetadata, 'bounds' | 'resolutionM' | 'name'>; source: TerrainSource }>
}

export const regionalLoaderAtom = capabilityAtom<RegionalLoader>('road-design:regional-loader', {
  load: refusing('No regional DEM reader was given.'),
})

/** The box the roads need the regional DEM over, and its key (corners to five decimals); null when it is not read. */
export interface RegionalAsk {
  box: readonly number[]
  key: string
}

export const regionalAskOf = (box: readonly number[] | null): RegionalAsk | null =>
  box ? { box, key: box.map((n) => n.toFixed(5)).join(',') } : null

export const regionalAskAtom = Atom.make<RegionalAsk | null>(null).pipe(
  Atom.withEquality((a: RegionalAsk | null, b: RegionalAsk | null) => (a?.key ?? null) === (b?.key ?? null)),
  Atom.keepAlive,
  Atom.withLabel('road-design:regional-ask'),
)

/** The regional DEM held for the session: the box it covers and its source. */
export interface HeldRegional {
  box: number[]
  source: TerrainSource
  cellM: number
  missing: boolean
}

export const regionalHeldAtom = Atom.make<HeldRegional | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('road-design:regional-held'),
)

/** Why the last load for a box failed, with the box's key; null when nothing failed. */
export interface RegionalFailure {
  message: string
  tried: string
}

/**
 * Loads the regional DEM for the box asked when the ground held does not cover it: the wide box first,
 * then the roads' own when the wide one is past the 64 tiles the loader reads. Its value is the last
 * failure, or null.
 */
export const regionalLoadAtom = Atom.make((get) => {
  const ask = get(regionalAskAtom)
  if (!ask) return Effect.succeed<RegionalFailure | null>(null)
  const held = get.once(regionalHeldAtom)
  if (held && boxHolds(held.box, ask.box)) return Effect.succeed<RegionalFailure | null>(null)
  const loader = get(regionalLoaderAtom)
  const wide = regionalBox(
    [
      [ask.box[0], ask.box[1]],
      [ask.box[2], ask.box[3]],
    ],
    REGIONAL_LOAD_MARGIN_M,
  )!
  return Effect.tryPromise({
    try: (signal) =>
      loader.load(wide, signal).catch((cause: unknown) => {
        if (signal.aborted) throw cause
        return loader.load(ask.box, signal)
      }),
    catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
  }).pipe(
    Effect.map((loaded): RegionalFailure | null => {
      const box = loaded.metadata.bounds ?? ask.box
      get.set(regionalHeldAtom, {
        box: [...box],
        source: loaded.source,
        cellM: loaded.metadata.resolutionM,
        missing: /missing tiles/.test(loaded.metadata.name),
      })
      return null
    }),
    Effect.catch((message: string) =>
      Effect.succeed<RegionalFailure | null>({
        message: /maximum 64 tiles/.test(message)
          ? 'The roads span more ground than the regional DEM loads at once (64 tiles).'
          : message,
        tried: ask.key,
      }),
    ),
  )
}).pipe(Atom.withLabel('road-design:regional-load'))
