/**
 * Castor's report bundle, built on the reviewer's click (`docs/state-atoms.md`, **A read started by a
 * click**): a function atom the page owns, whose value is the export's state. A newer export, Cancel
 * (a reset), a new result or the page going aborts the one running, and its worker with it. The
 * finished bundle goes to the click's own `deliver` (the download). Portable: the builder comes from
 * `castorReportBuilderAtom`, given by `state/web.ts` (`buildCastorReportInWorker`).
 */
import * as Effect from 'effect/Effect'
import * as Queue from 'effect/Queue'
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import type { CastorProject, CastorResult } from '@/features/forestry-castor/types'
import type { RasterFormatId } from '@/lib/geotiff/tiffFormats'

/**
 * The report's progress, as `outputs.ts` reports it (`CastorReportProgress`, which this module does not
 * import: that module builds the bundle and names the browser's `Blob`).
 */
export interface CastorReportProgress {
  message: string
  /** 0–1 across file preparation and compression. */
  fraction: number
}

export type CastorReportState =
  | { status: 'building'; progress: CastorReportProgress }
  | { status: 'done' }
  | { status: 'failed'; error: string }

/** Builds the bundle, reporting progress, and stops when `signal` aborts. */
export interface CastorReportBuilder {
  readonly build: (
    project: CastorProject,
    result: CastorResult,
    options: {
      signal: AbortSignal
      rasterFormat: RasterFormatId
      onProgress: (progress: CastorReportProgress) => void
    },
  ) => Promise<unknown>
}

export interface CastorReportAsk {
  project: CastorProject
  result: CastorResult
  rasterFormat: RasterFormatId
  /** Where the finished bundle goes. */
  deliver: (bundle: unknown) => void
}

/** The report builder: the browser's from `state/web.ts`, a test's fake. */
export const castorReportBuilderAtom = Atom.make<CastorReportBuilder>({
  build: () => Promise.reject(Error('No report builder was given.')),
}).pipe(Atom.keepAlive, Atom.withLabel('forestry-castor:report-builder'))

export const castorReportAtom = Atom.fn((ask: CastorReportAsk, get) => {
  const { build } = get(castorReportBuilderAtom)
  const replies = Stream.callback<CastorReportState>((queue) =>
    Effect.tryPromise({
      try: (signal) =>
        build(ask.project, ask.result, {
          signal,
          rasterFormat: ask.rasterFormat,
          onProgress: (progress) => {
            if (!signal.aborted) Queue.offerUnsafe(queue, { status: 'building', progress })
          },
        }),
      catch: (cause) => cause,
    }).pipe(
      Effect.match({
        onSuccess: (bundle): CastorReportState => {
          ask.deliver(bundle)
          return { status: 'done' }
        },
        onFailure: (cause): CastorReportState => ({
          status: 'failed',
          error: cause instanceof Error ? cause.message : 'The report bundle could not be created.',
        }),
      }),
      Effect.flatMap((last) =>
        Effect.sync(() => {
          Queue.offerUnsafe(queue, last)
          Queue.endUnsafe(queue)
        }),
      ),
      Effect.forkScoped,
    ),
  )
  const first: CastorReportState = { status: 'building', progress: { message: 'Preparing reports…', fraction: 0 } }
  return Stream.concat(Stream.succeed(first), replies)
}).pipe(Atom.withLabel('forestry-castor:report'))
