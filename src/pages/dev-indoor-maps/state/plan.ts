import * as Effect from 'effect/Effect'
import { AsyncResult, Atom } from 'effect/reactivity'
import { notAsked } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles, Fetch } from '@/lib/state/services'
import planUrl from '../campus-plan.json?url'
import {
  changePlan,
  countOf,
  ontoPlan,
  planChanges,
  planProblems,
  redoPlan,
  samePlan,
  startPlan,
  undoPlan,
  type KeptChanges,
  type PlanChanges,
  type PlanHistory,
  type PlanProblem,
} from '../planDraft'
import { checkPlan, formatPlan, readCampusPlan, type CampusPlan, type PlanFeature } from '../planLayers'

// The layers of the campus plan with this browser's changes. The editor and the export of maps read them; the map
// that visitors see never does.

const failed = (error: unknown) =>
  error instanceof Error ? error : new Error('The plan’s layers could not be opened.')
type SavedPlan = { hash: string; plan: CampusPlan }

const readPlanAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal): Promise<SavedPlan> => {
          const bytes = await files.bytes(planUrl, signal)
          const plan = readCampusPlan(JSON.parse(new TextDecoder().decode(bytes)))
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
          return { hash: Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join(''), plan }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:plan-read'))
/** The file as this page last saved it. */
const savedPlanAtom = Atom.make<SavedPlan | undefined>(undefined).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:plan-saved'),
)

const key = 'pgmaps-indoor-plan'
/** `was` is the project's file that the changes were made to. */
type Kept = { was: CampusPlan; history: PlanHistory }
/** Changes from an earlier visit, to put on the project's file once that is read. */
type Stored = { changes: KeptChanges }

/** Every feature kept has to read as one of the file does. */
function readStored(text: string): KeptChanges {
  const { features, buildings } = JSON.parse(text) as KeptChanges
  for (const side of ['was', 'now'] as const) {
    const plan = {
      features: features.flatMap((change): PlanFeature[] => (change[side] ? [change[side]] : [])),
      buildings: Object.fromEntries(buildings.map((change) => [change.id, change[side]])),
    }
    if (checkPlan(JSON.parse(formatPlan(plan))).faults.length) throw Error()
  }
  return { features, buildings }
}
const keptPlanAtom = Atom.writable(
  (): { kept?: Kept | Stored; saved: boolean } => {
    try {
      const stored = localStorage.getItem(key)
      return stored ? { kept: { changes: readStored(stored) }, saved: true } : { saved: true }
    } catch {
      return { saved: false }
    }
  },
  (ctx, kept: Kept) => {
    let saved = true
    try {
      const changes = planChanges(kept.was, kept.history.now)
      if (!countOf(changes)) localStorage.removeItem(key)
      else {
        const small: KeptChanges = {
          features: changes.features.map(({ id, was, now }) => ({ id, was, now })),
          buildings: changes.buildings.map(({ id, was, now }) => ({ id, was, now })),
        }
        localStorage.setItem(key, JSON.stringify(small))
      }
    } catch {
      saved = false
    }
    ctx.setSelf({ kept, saved })
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:plan-kept'))

/** Whether the layers are wanted: their step was opened, or there are changes to them. The file is only read then. */
export const planOpenAtom = Atom.writable(
  (get): boolean => !!get(keptPlanAtom).kept,
  (ctx, open: boolean) => ctx.setSelf(open),
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:plan-open'))

export type PlanEditing = {
  plan: CampusPlan
  /** The project's own. */
  file: CampusPlan
  hash: string
  history: PlanHistory
  kept: boolean
  /** The project's file has changed these as well since the changes were made. */
  both?: string[]
}
export type PlanAct =
  | 'undo'
  | 'redo'
  /** Ends a run of typing or nudges, so the next is a step of its own. */
  | 'settle'
  /** Goes on from the newer project file. */
  | 'accept'
  | { edit: (plan: CampusPlan) => CampusPlan; field?: string }

export const planAtom = Atom.writable(
  (get): AsyncResult.AsyncResult<PlanEditing, Error> => {
    const saved = get(savedPlanAtom)
    const { kept, saved: keeps } = get(keptPlanAtom)
    return AsyncResult.map(get(readPlanAtom), (read) => {
      const { hash, plan: file } = saved ?? read
      const desk = { file, hash, kept: keeps }
      if (!kept) return { ...desk, plan: file, history: startPlan(file) }
      if ('was' in kept && samePlan(kept.was, file)) return { ...desk, plan: kept.history.now, history: kept.history }
      // Steps made to an older file cannot be taken on this one.
      const { plan, both } = ontoPlan(file, 'was' in kept ? planChanges(kept.was, kept.history.now) : kept.changes)
      return { ...desk, plan, both: both.length ? both : undefined, history: startPlan(plan) }
    })
  },
  (ctx, act: PlanAct) => {
    const result = ctx.get(planAtom)
    if (!AsyncResult.isSuccess(result)) return
    const { history, file: was, both } = result.value
    const keep = (next: PlanHistory) => ctx.set(keptPlanAtom, { was, history: next })
    if (act === 'undo') keep(undoPlan(history))
    else if (act === 'redo') keep(redoPlan(history))
    else if (act === 'accept') keep(history)
    else if (act === 'settle') {
      if (history.field && !both) keep({ ...history, field: undefined })
    } else {
      const next = changePlan(history, act.edit(history.now), act.field)
      if (next !== history) keep(next)
    }
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:plan'))
export const planIdle = notAsked<PlanEditing, Error>('indoor-maps:plan-idle')

export type PlanPreview = { changes: PlanChanges; problems: PlanProblem[] }
export const planPreviewAtom = Atom.make((get) =>
  AsyncResult.map(get(planAtom), ({ file, plan }): PlanPreview => {
    const changes = planChanges(file, plan)
    return { changes, problems: planProblems(changes) }
  }),
).pipe(Atom.withLabel('indoor-maps:plan-preview'))
export const planPreviewIdle = notAsked<PlanPreview, Error>('indoor-maps:plan-preview-idle')

/** Writes the project's own file. Only the local dev server can. */
export const savePlanAtom = toolRuntime
  .fn(({ hash, plan }: SavedPlan, get) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const files = yield* DataFiles
      const saved = yield* Effect.tryPromise({
        try: async (signal): Promise<SavedPlan | undefined> => {
          if (!import.meta.env.DEV) throw Error('Only the local dev server can save to the project.')
          const reply = await fetch(files.url('/__dev_indoor_plan'), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hash, plan: JSON.parse(formatPlan(plan)) }),
            signal,
          })
          if (reply.status === 409) return undefined
          const answer = (await reply.json().catch(() => ({}))) as { hash?: string; error?: string }
          if (!reply.ok || !answer.hash) throw Error(answer.error || 'The project was not saved.')
          return { hash: answer.hash, plan }
        },
        catch: failed,
      })
      get.set(savedPlanAtom, saved)
      if (!saved) {
        get.refresh(readPlanAtom)
        return 'stale' as const
      }
      // Steps back stay possible, and so do changes made while it was being saved.
      const { kept } = get(keptPlanAtom)
      if (kept && 'was' in kept) get.set(keptPlanAtom, { was: saved.plan, history: kept.history })
      return 'saved' as const
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:save-plan'))
