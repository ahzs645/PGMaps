import { useAtomValue } from '@effect/atom-react'
import * as Effect from 'effect/Effect'
import { AsyncResult, Atom } from 'effect/reactivity'
import { notAsked } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import type { CampusTrees } from '../treePieces'

/** Something the campus model shows that can be left out, remembered in this browser. It is left out until it is turned on. */
const shownAtom = (what: string) => {
  const key = `pgmaps-campus-${what}`
  return Atom.writable(
    () => {
      try {
        return localStorage.getItem(key) === 'on'
      } catch {
        return false
      }
    },
    (ctx, on: boolean) => {
      try {
        if (on) localStorage.setItem(key, 'on')
        else localStorage.removeItem(key)
      } catch {
        // It still holds until the page is left.
      }
      ctx.setSelf(on)
    },
  ).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:' + what))
}
export const signsShownAtom = shownAtom('signs')
export const fencesShownAtom = shownAtom('fences')
export const treesShownAtom = shownAtom('trees')

/** The list of trees, which loads when they are asked for. */
const treesAtom = toolRuntime
  .atom(
    Effect.tryPromise({
      try: () => import('../campus-trees.json').then(({ default: trees }) => trees as unknown as CampusTrees),
      catch: (error) => (error instanceof Error ? error : new Error('The trees could not be loaded.')),
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:tree-list'))
const treesIdle = notAsked<CampusTrees, Error>('indoor-maps:tree-list-idle')
export function useTrees(wanted: boolean) {
  const loaded = useAtomValue(wanted ? treesAtom : treesIdle)
  return AsyncResult.isSuccess(loaded) ? loaded.value.trees : undefined
}
