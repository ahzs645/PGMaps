import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { followWorkspace, loadWorkspace, type Workspace } from '../../block-planning/store'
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
