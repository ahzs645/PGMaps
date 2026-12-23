/**
 * Step 1's DataBC reads (`steps/DataBcBaseline.tsx`): the order's unit and the past harvests and
 * fires round it, read in `baseline.worker.ts` with its progress, as a function atom whose value is
 * the read's state (`docs/state-atoms.md`, **A worker that reports progress**). A finished read
 * writes the plan through `edits.ts`, as the component did; cancelling resets the atom, which stops
 * the worker.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import { noWorker, workerReplies, WorkerFailure, type WorkerStarter } from '@/lib/state/worker'
import { BASELINE_SOURCE_LABELS, fromSource, type BaselineRead, type BaselineSource } from '../baselineImport'
import { replaceBaseline, setArea } from '../edits'
import type { OrderUnit } from '../orderUnits'
import type { Plan, Shape } from '../plan'
import { planAtom } from './plan'
import { nearbyPreview, type historyOptions, type NearbyTarget } from '../nearbyHistory'

export type BaselineReadState =
  | { status: 'idle' }
  | { status: 'unit'; progress: string }
  | { status: 'unit-read'; unit: OrderUnit }
  | { status: 'reading'; progress: string }
  | { status: 'done'; result: BaselineRead }
  | { status: 'failed'; error: string }

type WorkerReply = { progress?: string; result?: BaselineRead; unit?: OrderUnit; error?: string }

export type BaselineAsk =
  | { kind: 'unit'; district: string; ndu: string; readOn: string }
  | {
      kind: 'baseline'
      unit: Shape
      sources: BaselineSource[]
      earliestYear: number
      readOn: string
      marginMetres: number
    }

/**
 * How the DataBC worker is started: `state/web.ts` gives the browser's through `ToolState`, a test's
 * registry its own.
 */
export const baselineWorkerAtom = Atom.make<WorkerStarter>(noWorker('the DataBC reads')).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:baseline-worker'),
)

/** The plan once a baseline read is taken in: what the component's `edit` did. */
export function withBaselineRead(p: Plan, sources: BaselineSource[], result: BaselineRead): Plan {
  // An example's openings carry DataBC's record number under their own source line: the same record, not another.
  const read = new Set(result.disturbances.map((d) => d.dataBcId))
  const next = replaceBaseline(
    p,
    (d) => sources.some((s) => fromSource(d, s)) || (d.dataBcId !== undefined && read.has(d.dataBcId)),
    result.disturbances,
  )
  const stated = p.area.source.trim() && !p.area.source.startsWith('Inventory and disturbance history not yet')
  return setArea(next, {
    snapshotDate: result.readOn,
    baselineRead: { fromYear: result.fromYear, marginMetres: result.marginMetres, readOn: result.readOn },
    source: stated
      ? p.area.source
      : `${sources.map((s) => BASELINE_SOURCE_LABELS[s]).join(' and ')}, read ${result.readOn}${
          result.marginMetres ? ` to ${result.marginMetres / 1000} km past` : ', clipped to'
        } ${p.area.unit?.source}.`,
  })
}

/**
 * Writing an ask starts the read (a newer one stops the older); the value is the read's state from
 * its first progress line to its end.
 */
export const baselineReadAtom = Atom.fn((ask: BaselineAsk, get) => {
  const unitAsk = ask.kind === 'unit'
  const first: BaselineReadState = unitAsk
    ? { status: 'unit', progress: 'Asking DataBC for the order’s units…' }
    : { status: 'reading', progress: 'Asking DataBC…' }
  const replies = workerReplies<WorkerReply>(get(baselineWorkerAtom).start, ask, {
    last: (reply) => !reply.progress,
    startFailure: 'The read could not start.',
  }).pipe(
    Stream.mapEffect((data): Effect.Effect<BaselineReadState> => {
      if (data.progress) return Effect.succeed({ status: unitAsk ? 'unit' : 'reading', progress: data.progress })
      if (unitAsk) {
        if (data.error || !data.unit)
          return Effect.succeed({ status: 'failed', error: data.error ?? 'Nothing came back.' })
        const unit = data.unit
        return Effect.sync(() => {
          get.registry.update(planAtom, (p) => setArea(p, { unit: { source: unit.source, geometry: unit.geometry } }))
          return { status: 'unit-read', unit }
        })
      }
      if (data.error || !data.result)
        return Effect.succeed({ status: 'failed', error: data.error ?? 'Nothing came back.' })
      const result = data.result
      return Effect.sync(() => {
        get.registry.update(planAtom, (p) => withBaselineRead(p, ask.sources, result))
        return { status: 'done', result }
      })
    }),
    Stream.catchTag('WorkerFailure', (failure: WorkerFailure) =>
      Stream.succeed<BaselineReadState>({ status: 'failed', error: failure.message }),
    ),
  )
  return Stream.concat(Stream.succeed(first), replies)
}).pipe(Atom.withLabel('block-planning:baseline-read'))

type NearbyAsk = { target: NearbyTarget; mode: keyof typeof historyOptions; marginMetres: number; readOn: string }
export type NearbyReadState =
  | { status: 'idle' }
  | { status: 'reading'; progress: string }
  | { status: 'failed'; error: string }
  | { status: 'preview'; preview: ReturnType<typeof nearbyPreview> }

/** Use the same worker and clipping rules, but leave the plan untouched until the preview is accepted. */
export const nearbyReadAtom = Atom.fn(({ target, mode, marginMetres, readOn }: NearbyAsk, get) => {
  const original = get.registry.get(planAtom)
  const request: BaselineAsk = {
    kind: 'baseline',
    sources: mode === 'both' ? ['cutblocks', 'fires'] : [mode],
    unit: target.geometry,
    earliestYear: Math.min(target.first, Number(readOn.slice(0, 4))),
    readOn,
    marginMetres,
  }
  const responses = workerReplies<WorkerReply>(get(baselineWorkerAtom).start, request, {
    last: (reply) => !reply.progress,
    startFailure: 'The local history read could not start.',
  }).pipe(
    Stream.map((data): NearbyReadState => {
      if (data.progress) return { status: 'reading', progress: data.progress }
      if (data.error || !data.result) return { status: 'failed', error: data.error ?? 'No read returned.' }
      try {
        return { status: 'preview', preview: nearbyPreview(original, target, mode, data.result) }
      } catch (error) {
        return {
          status: 'failed',
          error: error instanceof Error ? error.message : 'The returned records could not be saved.',
        }
      }
    }),
    Stream.catchTag('WorkerFailure', (failure: WorkerFailure) =>
      Stream.succeed<NearbyReadState>({ status: 'failed', error: failure.message }),
    ),
  )
  return Stream.concat(
    Stream.succeed<NearbyReadState>({ status: 'reading', progress: 'Reading the selected area from DataBC…' }),
    responses,
  )
}).pipe(Atom.withLabel('block-planning:nearby-history'))
