import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { loadWorkspace } from '../../block-planning/store'

export const workspaceAtom = toolRuntime
  .atom(Effect.tryPromise({ try: loadWorkspace, catch: (e) => e }))
  .pipe(Atom.withLabel('forestry:projects'))
