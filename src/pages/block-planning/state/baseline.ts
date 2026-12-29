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
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import { noWorker, workerReplies, WorkerFailure, type WorkerStarter } from '@/lib/state/worker'
import { BASELINE_SOURCE_LABELS, fromSource, type BaselineRead, type BaselineSource } from '../baselineImport'
import { replaceBaseline, setArea } from '../edits'
import { orderUnitAt, type OrderUnit } from '../orderUnits'
import type { Plan, Shape } from '../plan'
import { planAtom } from './plan'
import { READY_FOLDER, readyFor, readyUnits, unpackUnit, type ReadyFile, type ReadyUnit } from '../readyUnit'
import { nearbyPreview, type historyOptions, type NearbyTarget } from '../nearbyHistory'

/** Reads one file of the ready-made units, unpacked. `state/web.ts` gives the browser's, which needs its gzip. */
export const readyFileAtom = Atom.make<{ read: (path: string) => Promise<unknown> }>({
  read: () => Promise.reject(Error('Nothing reads the ready-made units here.')),
}).pipe(Atom.keepAlive, Atom.withLabel('block-planning:ready-file'))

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

export type UnitFindState =
  | { status: 'idle' | 'asking' | 'none' }
  | { status: 'found'; district: string; ndu: string }
  | { status: 'failed'; error: string }
/** The order's unit a point is in. The point is all that is sent. */
export const unitAtAtom = toolRuntime
  .fn((at: readonly [number, number]) =>
    Stream.concat(
      Stream.succeed<UnitFindState>({ status: 'asking' }),
      Stream.fromEffect(
        Effect.gen(function* () {
          const { fetch } = yield* Fetch
          return yield* Effect.promise((signal) =>
            orderUnitAt(at, fetch, signal).then(
              (unit): UnitFindState => (unit ? { status: 'found', ...unit } : { status: 'none' }),
              (): UnitFindState => ({
                status: 'failed',
                error: 'DataBC could not say which unit this is. Try again, or choose it above.',
              }),
            ),
          )
        }),
      ),
    ),
  )
  .pipe(Atom.withLabel('block-planning:unit-at'))

/** The ready-made unit for the plan's area, or null where none is kept. A list that cannot be read offers none. */
export const readyUnitAtom = Atom.family((key: string) =>
  toolRuntime
    .atom((get) =>
      Effect.promise(async (): Promise<ReadyUnit | null> => {
        const [district, ndu] = key.split('|')
        return readyFor(await readyUnits(get(readyFileAtom).read).catch(() => []), { district, ndu }) ?? null
      }),
    )
    .pipe(Atom.withLabel('block-planning:ready-unit')),
)

/** Puts a ready-made unit in the plan: its boundary and every opening and fire, as the two reads would. */
export const readyLoadAtom = toolRuntime
  .fn((ready: ReadyUnit, get) =>
    Stream.concat(
      Stream.succeed<BaselineReadState>({ status: 'reading', progress: `Loading ${ready.ndu}…` }),
      Stream.fromEffect(
        Effect.tryPromise({
          try: () => get.registry.get(readyFileAtom).read(`${READY_FOLDER}/${ready.file}`),
          catch: () => 'The ready-made unit could not be loaded. Try again, or read it from DataBC.',
        }).pipe(
          Effect.map((file): BaselineReadState => {
            const { unit, read } = unpackUnit(file as ReadyFile)
            const { area } = get.registry.get(planAtom)
            if (area.district !== ready.district || area.ndu !== ready.ndu)
              return { status: 'failed', error: 'The plan’s unit changed while this loaded, so nothing was added.' }
            get.registry.update(planAtom, (p) => withBaselineRead(setArea(p, { unit }), ['cutblocks', 'fires'], read))
            return { status: 'done', result: read }
          }),
          Effect.catch((error) => Effect.succeed<BaselineReadState>({ status: 'failed', error })),
        ),
      ),
    ),
  )
  .pipe(Atom.withLabel('block-planning:ready-load'))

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
