import { Atom } from 'effect/reactivity'
import type { Theatre } from '../hallFrames'

const key = 'pgmaps-campus-theatre'
const known: readonly string[] = ['flat', 'steps', 'seats', 'tablets'] satisfies Theatre[]
const first: Theatre = 'seats'
/** What the map shows of the lecture theatres, remembered in this browser. Without real materials the seats are steps. */
export const theatreAtom = Atom.writable(
  (): Theatre => {
    try {
      const kept = localStorage.getItem(key)
      return kept && known.includes(kept) ? (kept as Theatre) : first
    } catch {
      return first
    }
  },
  (ctx, next: Theatre) => {
    try {
      localStorage.setItem(key, next)
    } catch {
      // It still holds until the page is left.
    }
    ctx.setSelf(next)
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:theatre'))
