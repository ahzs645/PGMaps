/**
 * The WARS tab's winter range layer, on its worker (`docs/state-atoms.md`, **Workers**). Portable.
 *
 * Showing the layer starts a worker for the chosen mode, which reads and processes the ranges once
 * (`warsWinterRangeLoadAtom`) and then answers which of the shown collisions fall in moose winter
 * range, again each time they change (`warsWinterRangeOverlapAtom`); a newer set of collisions drops
 * the older ask, as the request id did. Hiding the layer, leaving the tab or changing the mode stops
 * the worker and lets go of the blob URL it made, as the hook's cleanup did. The page's choices reach
 * it through `warsWinterRangeAskAtom`, which the hook mirrors from the address and the filters.
 */
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import { Atom } from 'effect/reactivity'
import * as Stream from 'effect/Stream'
import { WorkerFailure, workerConnection, type WorkerConnection, type WorkerStarter } from '@/lib/state/worker'
import type { WinterRangePoint } from '../warsWinterRangeCore'
import {
  WARS_WINTER_RANGE_PATH,
  type WarsWinterRangeMode,
  type WinterRangeAsk,
  type WinterRangeWorkerResponse,
} from '../warsWinterRangeProtocol'

/** Starts the worker, and lets go of a blob URL it made (`URL.revokeObjectURL` in the browser). */
export interface WinterRangeWorker extends WorkerStarter {
  readonly release: (url: string) => void
}

export const warsWinterRangeWorkerAtom = Atom.make<WinterRangeWorker>({
  start: () => {
    throw Error('No worker was given for the winter range layer.')
  },
  release: () => {},
}).pipe(Atom.keepAlive, Atom.withLabel('pgdata:wars-winter-range-worker'))

export interface WinterRangeAskState {
  enabled: boolean
  mode: WarsWinterRangeMode
  points: WinterRangePoint[]
}

export const warsWinterRangeAskAtom = Atom.make<WinterRangeAskState>({
  enabled: false,
  mode: 'inline',
  points: [],
}).pipe(Atom.keepAlive, Atom.withLabel('pgdata:wars-winter-range-ask'))

/** The mode while the layer is shown, else `null`: what decides whether a worker runs. */
const shownModeAtom = Atom.make((get) => {
  const ask = get(warsWinterRangeAskAtom)
  return ask.enabled ? ask.mode : null
}).pipe(Atom.withLabel('pgdata:wars-winter-range-mode'))

/** The collisions asked about, compared by identity, as the hook's effect compared them. */
const pointsAtom = Atom.make((get) => get(warsWinterRangeAskAtom).points).pipe(
  Atom.withEquality((a, b) => a === b),
  Atom.withLabel('pgdata:wars-winter-range-points'),
)

interface Session {
  mode: WarsWinterRangeMode
  connection: WorkerConnection<WinterRangeAsk, WinterRangeWorkerResponse>
}

export const warsWinterRangeSessionAtom = Atom.make((get): Session | null => {
  const mode = get(shownModeAtom)
  if (!mode) return null
  const connection = workerConnection<WinterRangeAsk, WinterRangeWorkerResponse>(get(warsWinterRangeWorkerAtom).start, {
    idOf: (reply) => reply.id,
    last: () => true,
    failure: (reply) => (reply.type === 'error' ? reply.error : undefined),
    startFailure: 'Winter range worker failed',
  })
  get.addFinalizer(() => connection.stop())
  return { mode, connection }
}).pipe(Atom.withLabel('pgdata:wars-winter-range-session'))

const answer = (session: Session, ask: WinterRangeAsk) =>
  session.connection.ask(ask).pipe(
    Stream.runHead,
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(new WorkerFailure({ message: 'Winter range worker failed' })),
        onSome: Effect.succeed,
      }),
    ),
  )

export type WinterRangeLoaded = Extract<WinterRangeWorkerResponse, { type: 'loaded' }>

/** The ranges as the map draws them, or `null` while the layer is hidden. */
export const warsWinterRangeLoadAtom = Atom.make((get) => {
  const session = get(warsWinterRangeSessionAtom)
  if (!session) return Effect.succeed<WinterRangeLoaded | null>(null)
  const { release } = get(warsWinterRangeWorkerAtom)
  let made: string | null = null
  get.addFinalizer(() => {
    if (made) release(made)
  })
  return answer(session, { type: 'load', url: WARS_WINTER_RANGE_PATH, mode: session.mode }).pipe(
    Effect.map((reply) => {
      const loaded = reply as WinterRangeLoaded
      if (typeof loaded.data === 'string') made = loaded.data
      return loaded
    }),
  )
}).pipe(Atom.withLabel('pgdata:wars-winter-range-load'))

/** Which shown collisions fall in moose winter range, asked once the ranges are read. */
export const warsWinterRangeOverlapAtom = Atom.make((get) => {
  const session = get(warsWinterRangeSessionAtom)
  if (!session) return Effect.succeed(null)
  const points = get(pointsAtom)
  return Effect.gen(function* () {
    yield* get.result(warsWinterRangeLoadAtom)
    const reply = yield* answer(session, { type: 'overlap', points })
    return reply.type === 'overlap' ? reply.overlap : null
  })
}).pipe(Atom.withLabel('pgdata:wars-winter-range-overlap'))
