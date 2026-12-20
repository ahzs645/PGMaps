/**
 * Candidate seedlots at the inspected point, as atoms (`docs/state-atoms.md`): the BEC 10 variant
 * under the point on the CBST tool's own map, and the tool's cutblock answer for a species there, both
 * read from the CBST Seedlot Selection Tool's published files through the `Fetch` service. Keyed by
 * what they read, so a new point or species leaves the last read to be interrupted. Portable.
 */
import * as Effect from 'effect/Effect'
import { readFamily, readFailure, notAsked } from '@/lib/state/reads'
import { Fetch } from '@/lib/state/services'
import type { CbstSpecies } from '@/lib/forestry/seedTransfer/cbst'
import {
  CBST_VARIANT_MAP,
  cachedRanges,
  cbstFiles,
  httpRanges,
  selectForCutblock,
  variantAt,
  type CbstSelection,
} from '@/lib/forestry/seedTransfer/source'

/** The variant under [longitude, latitude], rounded to 1e-6° so a re-render keeps the same atom. */
export const cbstVariantAtom = readFamily('cciss:cbst-variant', ([longitude, latitude]: [number, number]) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({
      try: (signal) => variantAt(cachedRanges(httpRanges(fetch, CBST_VARIANT_MAP, signal)), longitude, latitude),
      catch: readFailure,
    })
  }),
)

export const cbstSelectionAtom = readFamily(
  'cciss:cbst-selection',
  ({ species, sites }: { species: CbstSpecies; sites: string[] }) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const files = cbstFiles(species)
      return yield* Effect.tryPromise({
        try: (signal) =>
          selectForCutblock(
            {
              transfers: cachedRanges(httpRanges(fetch, files.transfers, signal)),
              seedlots: cachedRanges(httpRanges(fetch, files.seedlots, signal)),
            },
            species,
            sites,
          ),
        catch: readFailure,
      })
    }),
)

export const noSelectionAtom = notAsked<CbstSelection, unknown>('cciss:cbst-no-selection')

/** The point as the variant atom keys it. */
export const variantPoint = (point: [number, number]): [number, number] => [
  Math.round(point[0] * 1e6) / 1e6,
  Math.round(point[1] * 1e6) / 1e6,
]
