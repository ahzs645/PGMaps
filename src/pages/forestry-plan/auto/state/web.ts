import * as Effect from 'effect/Effect'
import * as Stream from 'effect/Stream'
import { Atom } from 'effect/reactivity'
import { demTileRange } from '@pgmaps/geo-toolkit/terrain'
import { loadElevationGrid } from '@/lib/forestry/terrain/demLoader'
import { localDay } from '@/lib/state/clock'
import { readFailure, readStates, readWithProgress, type ReadFailure } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import { workerCall } from '@/lib/state/worker'
import type { Basin } from '../../../eca/model'
import { historyWorker } from '../../../eca/state/web'
import { rememberFacts } from '../../../block-planning/store'
import { gatheredAtom } from '../../state/web'
import { withFacts, type Part } from '../facts'
import { accessReader } from '../readAccess'
import { readHeights } from '../readHeights'
import { readClosed, takeOut, type Cut } from '../../cut'
import { readBlockFacts, type BlockToRead, type Readers } from '../read'

export interface LookupAsk {
  projectId: string
  blocks: (BlockToRead & { name: string })[]
}
export type Lookup =
  | { status: 'idle' }
  | { status: 'reading'; name: string; done: number; total: number; part?: Part }
  | { status: 'done'; failed?: string }

const LINE_OF_SIGHT_ZOOM = 12
const terrain: Readers['terrain'] = async (points, signal) => {
  const lng = points.map((p) => p.lng)
  const lat = points.map((p) => p.lat)
  const bounds = [Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)] as const
  const { grid } = await loadElevationGrid({ range: demTileRange([...bounds], LINE_OF_SIGHT_ZOOM, 200), signal })
  return grid
}

/** Reads the blocks given, one at a time, keeping each as it finishes. Leaving the page stops it. */
export const lookupAtom = toolRuntime
  .fn((ask: LookupAsk, get) =>
    readStates({
      first: { status: 'reading', name: ask.blocks[0]?.name ?? '', done: 0, total: ask.blocks.length } as Lookup,
      read: Effect.gen(function* () {
        const { fetch } = yield* Fetch
        const readOn = yield* localDay
        const access = accessReader(fetch)
        const history: Readers['history'] = (request, signal) =>
          Effect.runPromise(
            workerCall<{ basin: Basin } | { error: string }>(historyWorker.start, { request, readOn }),
            { signal },
          ).then((reply) => {
            if ('error' in reply) throw Error(reply.error)
            return reply.basin
          })
        return readWithProgress(async (signal, onProgress: (state: Lookup) => void) => {
          for (const [done, { name, ...block }] of ask.blocks.entries()) {
            const step = { status: 'reading' as const, name, done, total: ask.blocks.length }
            onProgress(step)
            const facts = await readBlockFacts(block, {
              fetch,
              history,
              terrain,
              access,
              heights: readHeights,
              readOn,
              signal,
              onStep: (part) => onProgress({ ...step, part }),
            })
            await rememberFacts(ask.projectId, facts)
            get.set(gatheredAtom, withFacts(get(gatheredAtom), facts))
          }
        }, readFailure)
      }),
      progress: (state) => state,
      done: () => ({ status: 'done' }) as Lookup,
      failed: (failed) => ({ status: 'done', failed }) as Lookup,
    }).pipe(Stream.withSpan('forestry:lookup')),
  )
  .pipe(Atom.withLabel('forestry:lookup'))

export type Cutting = { status: 'idle' } | { status: 'reading' } | { status: 'done'; cut?: Cut; failed?: string }
/** What is left of a block without the ground some mapped orders close to harvest. Nothing is saved. */
export const cutAtom = toolRuntime
  .fn((ask: { ids: string[]; geometry: BlockToRead['geometry']; shapes?: BlockToRead['geometry'][] }) =>
    readStates({
      first: { status: 'reading' } as Cutting,
      read: Effect.map(Fetch, ({ fetch }) =>
        readWithProgress<Cutting, Cut, ReadFailure>(
          async (signal) =>
            takeOut(ask.geometry, [
              ...(ask.shapes ?? []),
              ...(ask.ids.length ? await readClosed(ask.ids, ask.geometry, fetch, signal) : []),
            ]),
          readFailure,
        ),
      ),
      progress: (): Cutting => ({ status: 'reading' }),
      done: (cut) => ({ status: 'done', cut }) as Cutting,
      failed: (failed) => ({ status: 'done', failed }) as Cutting,
    }).pipe(Stream.withSpan('forestry:cut')),
  )
  .pipe(Atom.withLabel('forestry:cut'))
