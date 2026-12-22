import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { followWorkspace, loadWorkspace, type Workspace } from '../../block-planning/store'
import { automaticLookups, setAutomaticLookups } from '../lookupSetting'
import type { BlockFacts } from '../auto/facts'

export const workspaceAtom = toolRuntime
  .atom(Effect.tryPromise({ try: loadWorkspace, catch: (e) => e }))
  .pipe(Atom.withLabel('forestry:projects'))

/** The open project as it is stored now, followed as any tool or tab of the browser writes to it. */
export const liveWorkspaceAtom = Atom.make<{ workspace?: Workspace; failed?: boolean }>((get) => {
  get.addFinalizer(
    followWorkspace(
      (workspace) => get.setSelf({ workspace }),
      () => get.setSelf({ failed: true }),
    ),
  )
  return {}
}).pipe(Atom.withLabel('forestry:live-project'))

/** What this visit has read since the project was opened. The store keeps the same. */
export const gatheredAtom = Atom.make<BlockFacts[]>([]).pipe(Atom.keepAlive, Atom.withLabel('forestry:gathered'))

/** The blocks shown in the list of all blocks: a group's id, '' for all of them. It outlasts a save. */
export const shownGroupAtom = Atom.make<{ projectId: string; id: string } | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('forestry:shown-group'),
)

const PLAN_SECTIONS = ['block', 'roads', 'rules', 'legal', 'all', 'sales'] as const
export type PlanSection = (typeof PLAN_SECTIONS)[number]
const SECTION = 'pgmaps-forestry-section'
/** The section of the plan on screen. It outlasts a save, a trip to a tool and back, and a reload of the tab. */
export const planSectionAtom = Atom.writable(
  (): PlanSection => {
    try {
      return PLAN_SECTIONS.find((s) => s === sessionStorage.getItem(SECTION)) ?? 'block'
    } catch {
      return 'block'
    }
  },
  (ctx, next: PlanSection) => {
    try {
      sessionStorage.setItem(SECTION, next)
    } catch {
      // The choice then lasts until the page is reloaded.
    }
    ctx.setSelf(next)
  },
).pipe(Atom.keepAlive, Atom.withLabel('forestry:plan-section'))

/** Whether a block is read against public records as it opens (`lookupSetting.ts`), switched in My defaults. */
export const automaticAtom = Atom.writable(
  () => automaticLookups(),
  (ctx, on: boolean) => {
    setAutomaticLookups(on)
    ctx.setSelf(on)
  },
).pipe(Atom.keepAlive, Atom.withLabel('forestry:automatic-lookups'))
