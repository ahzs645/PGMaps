/**
 * The page's one old forest worker, as atoms (`docs/state-atoms.md`, **Workers**, _A long-lived
 * shared worker_). The panel's calculation, the Mackenzie order's and the map's drawing all ask the
 * same worker, so they run on the same session reads and prepared units. Leaving the page stops it.
 *
 * Portable: the browser's worker is given by `state/web.ts`.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import { isoNow } from '@/lib/state/clock'
import { toolRuntime } from '@/lib/state/runtime'
import { noWorker, workerConnection, type WorkerConnection, type WorkerStarter } from '@/lib/state/worker'
import { setCheck } from '../edits'
import type { OldForestDrawing } from '../oldForest/drawing'
import type { OldForestAsk, OldForestReply } from '../oldForest/protocol'
import type { Plan } from '../plan'
import { planAtom } from './plan'

type Ask<T = OldForestAsk> = T extends unknown ? Omit<T, 'id'> : never

/**
 * How the old forest worker is started: `state/web.ts` gives the browser's through `ToolState`, a
 * test's registry its own.
 */
export const oldForestWorkerAtom = Atom.make<WorkerStarter>(noWorker('the old forest calculation')).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:old-forest-worker'),
)

/**
 * The connection every ask goes through. The worker starts with the first ask and keeps its reads
 * for the next; `stop` (Cancel) ends every ask waiting and the session's reads with it; the
 * registry going (leaving the page) stops it too.
 */
export const oldForestConnectionAtom = Atom.make((get): WorkerConnection<Ask, OldForestReply> => {
  const connection = workerConnection<Ask, OldForestReply>(get(oldForestWorkerAtom).start, {
    idOf: (reply) => reply.id,
    last: (reply) => !reply.progress,
    failure: (reply) => reply.error,
    startFailure: 'The calculation could not start.',
  })
  get.addFinalizer(() => connection.stop())
  return connection
}).pipe(Atom.keepAlive, Atom.withLabel('block-planning:old-forest-connection'))

/** The plan as the worker takes it: without what no calculation reads. */
const askedPlan = (plan: Plan): Plan => ({
  ...plan,
  reviews: {},
  landscape: {},
  packs: [],
  zones: undefined,
  checks: undefined,
})

/** Where a calculation stands, as the panels show it. */
export type OldForestRunState =
  | { status: 'idle' }
  | { status: 'running'; progress: string }
  | { status: 'failed'; error: string }

const IDLE: OldForestRunState = { status: 'idle' }

/**
 * A calculation's replies as the panel's state. The final reply is kept in the plan by `keep`; a
 * plain stop (Cancel) is idle, any other stop or failure is shown.
 */
function calculation(
  get: Atom.FnContext,
  ask: (ranOn: string) => Ask,
  keep: (reply: OldForestReply) => ((plan: Plan) => Plan) | null,
): Stream.Stream<OldForestRunState> {
  const replies = Stream.fromEffect(isoNow).pipe(
    Stream.flatMap((now) => get(oldForestConnectionAtom).ask(ask(now.slice(0, 10)))),
    Stream.mapEffect((reply): Effect.Effect<OldForestRunState> => {
      if (reply.progress) return Effect.succeed({ status: 'running', progress: reply.progress })
      const change = keep(reply)
      if (!change) return Effect.succeed({ status: 'failed', error: 'Nothing came back.' })
      return Effect.sync(() => {
        get.registry.update(planAtom, change)
        return IDLE
      })
    }),
    Stream.catchTags({
      WorkerStopped: (stopped) =>
        Stream.succeed<OldForestRunState>(
          stopped.message === 'Stopped.' ? IDLE : { status: 'failed', error: stopped.message },
        ),
      WorkerFailure: (failure) => Stream.succeed<OldForestRunState>({ status: 'failed', error: failure.message }),
    }),
  )
  return Stream.concat(Stream.succeed<OldForestRunState>({ status: 'running', progress: 'Starting…' }), replies)
}

/**
 * Objectives A and B for every schedule (`OldForestSection`). Writing the plan as clicked and its key
 * starts it; the record goes into the plan when it comes back, even if the panel has been left. Kept
 * alive so the panel finds it running when it comes back.
 */
export const oldForestCalculationAtom = toolRuntime
  .fn((ask: { plan: Plan; key: string }, get) =>
    calculation(
      get,
      (ranOn) => ({ kind: 'calculate', plan: askedPlan(ask.plan), key: ask.key, ranOn }),
      (reply) => (reply.record ? (p) => setCheck(p, 'oldForest', reply.record!) : null),
    ),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('block-planning:old-forest-calculation'))

/** The Mackenzie order's old and old interior forest (`MackenzieOldForestSection`), on the same worker. */
export const mackenzieCalculationAtom = toolRuntime
  .fn((ask: { plan: Plan; key: string }, get) =>
    calculation(
      get,
      (ranOn) => ({ kind: 'mackenzie', plan: askedPlan(ask.plan), key: ask.key, ranOn }),
      (reply) => (reply.mackenzie ? (p) => setCheck(p, 'mackenzieOldForest', reply.mackenzie!) : null),
    ),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('block-planning:mackenzie-calculation'))

/** The last drawing the map showed, kept up while the next schedule or year is drawn. */
export const oldForestDrawingAtom = Atom.make<OldForestDrawing | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:old-forest-drawing'),
)

/** One draw as the map hook shows it. */
export type OldForestDrawState =
  | { status: 'drawing'; schedule: string; year: number; progress: string }
  | { status: 'drawn' }
  | { status: 'stopped' }
  | { status: 'failed'; error: string }

/** Which drawing the map wants: the record's key, the schedule and the year. */
export const drawWanted = (key: string, schedule: string, year: number) => `${key}|${schedule}|${year}`

/**
 * One draw, by what is wanted (`drawWanted`). The map hook reads it only while the layer is on and
 * the record current, so nothing is drawn otherwise; when the year or schedule changes it stops
 * reading the old one, whose replies are then dropped, and the worker answers an older draw still
 * waiting as superseded. The plan is read as it stands when the draw starts, not followed.
 */
export const oldForestDrawAtom = Atom.family((wanted: string) =>
  toolRuntime
    .atom((get): Stream.Stream<OldForestDrawState> => {
      const [key, schedule, yearText] = wanted.split('|')
      const year = Number(yearText)
      const plan = get.once(planAtom)
      const replies = Stream.fromEffect(isoNow).pipe(
        Stream.flatMap((now) =>
          get(oldForestConnectionAtom).ask({
            kind: 'draw',
            plan: askedPlan(plan),
            key,
            ranOn: now.slice(0, 10),
            schedule,
            year,
          }),
        ),
        Stream.mapEffect((reply): Effect.Effect<OldForestDrawState> => {
          if (reply.progress) return Effect.succeed({ status: 'drawing', schedule, year, progress: reply.progress })
          const drawing = reply.drawing
          if (!drawing) return Effect.succeed({ status: 'drawn' })
          return Effect.sync(() => {
            get.set(oldForestDrawingAtom, drawing)
            return { status: 'drawn' }
          })
        }),
        Stream.catchTags({
          WorkerStopped: () => Stream.succeed<OldForestDrawState>({ status: 'stopped' }),
          WorkerFailure: (failure) => Stream.succeed<OldForestDrawState>({ status: 'failed', error: failure.message }),
        }),
      )
      return Stream.concat(
        Stream.succeed<OldForestDrawState>({
          status: 'drawing',
          schedule,
          year,
          progress: `Drawing old forest for ${year}…`,
        }),
        replies,
      )
    })
    .pipe(Atom.withLabel(`block-planning:old-forest-draw:${wanted}`)),
)
