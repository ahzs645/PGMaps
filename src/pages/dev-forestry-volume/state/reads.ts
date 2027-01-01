/**
 * The timber volume page's raster reads for the area in hand (`docs/state-atoms.md`, **Async
 * reads**): ESA CCI biomass for a year, and each brought volume raster. Each is a function atom
 * written the area's box and key; a newer ask, a reset or the page going aborts the reads in hand.
 * What reads the cells is a capability (`windowReaderAtom`): the browser's is `readSourceWindows`
 * with `rasterDeps`, given by `state/web.ts`; a test gives its own. Portable.
 */
import * as Effect from 'effect/Effect'
import * as Queue from 'effect/Queue'
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import type { LonLatBounds, RasterWindow } from '@/lib/rasterSources/window'

/** A read as the page shows it: the key it was made for, its windows, or why there are none. */
export interface WindowsRead {
  key: string
  value: RasterWindow[] | null
  error: string | null
  loading: boolean
}
export const IDLE_WINDOWS: WindowsRead = { key: '', value: null, error: null, loading: false }

/** What to read: the biomass map for a year, or one brought raster's files. */
export type WindowSource =
  | { kind: 'biomass'; year: number }
  | { kind: 'files'; name: string; files: readonly unknown[] }

export interface WindowReader {
  read: (source: WindowSource, bounds: LonLatBounds, signal: AbortSignal) => Promise<RasterWindow[]>
}

const noReader: WindowReader = {
  read: () => Promise.reject(new Error('No raster reader was given to the timber volume page.')),
}

/** The cell reader (a capability). */
export const windowReaderAtom = Atom.make<WindowReader>(noReader).pipe(
  Atom.keepAlive,
  Atom.withLabel('timber-volume:window-reader'),
)

const messageOf = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)

const readOnce = (reader: WindowReader, source: WindowSource, bounds: LonLatBounds, key: string, fallback: string) =>
  Effect.tryPromise({ try: (signal) => reader.read(source, bounds, signal), catch: (e) => e }).pipe(
    Effect.match({
      onSuccess: (value): WindowsRead => ({ key, value, error: null, loading: false }),
      onFailure: (e): WindowsRead => ({ key, value: null, error: messageOf(e, fallback), loading: false }),
    }),
  )

export interface BiomassAsk {
  key: string
  bounds: LonLatBounds
  year: number
}

/** ESA CCI biomass under the area for one year. */
export const biomassReadAtom = Atom.fn((ask: BiomassAsk, get) =>
  Stream.callback<WindowsRead>((queue) =>
    Effect.gen(function* () {
      Queue.offerUnsafe(queue, { key: ask.key, value: null, error: null, loading: true })
      const reader = get(windowReaderAtom)
      yield* readOnce(
        reader,
        { kind: 'biomass', year: ask.year },
        ask.bounds,
        ask.key,
        'ESA CCI biomass could not be read.',
      ).pipe(
        Effect.flatMap((last) =>
          Effect.sync(() => {
            Queue.offerUnsafe(queue, last)
            Queue.endUnsafe(queue)
          }),
        ),
        Effect.forkScoped,
      )
    }),
  ),
).pipe(Atom.withLabel('timber-volume:biomass-read'))

export interface RastersAsk {
  key: string
  bounds: LonLatBounds
  rasters: ReadonlyArray<{ id: string; name: string; files: readonly unknown[] }>
}

/** Every brought raster under the area, read side by side; each reports as it ends. */
export const rasterReadsAtom = Atom.fn((ask: RastersAsk, get) =>
  Stream.callback<Record<string, WindowsRead>>((queue) =>
    Effect.gen(function* () {
      const reader = get(windowReaderAtom)
      let reads: Record<string, WindowsRead> = Object.fromEntries(
        ask.rasters.map((r) => [r.id, { key: ask.key, value: null, error: null, loading: true }]),
      )
      Queue.offerUnsafe(queue, reads)
      yield* Effect.forEach(
        ask.rasters,
        (r) =>
          readOnce(
            reader,
            { kind: 'files', name: r.name, files: r.files },
            ask.bounds,
            ask.key,
            `${r.name} could not be read.`,
          ).pipe(
            Effect.flatMap((read) =>
              Effect.sync(() => {
                reads = { ...reads, [r.id]: read }
                Queue.offerUnsafe(queue, reads)
              }),
            ),
          ),
        { concurrency: 'unbounded', discard: true },
      ).pipe(
        Effect.flatMap(() => Effect.sync(() => Queue.endUnsafe(queue))),
        Effect.forkScoped,
      )
    }),
  ),
).pipe(Atom.withLabel('timber-volume:raster-reads'))
