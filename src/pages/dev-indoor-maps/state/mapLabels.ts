import { Atom } from 'effect/reactivity'
import { isLabelGroup, type LabelGroup } from '../campusMarks'

const KEY = 'pgmaps-campus-labels-off'

/** Those left off, remembered in this browser. */
export const labelsOffAtom = Atom.writable(
  (): ReadonlySet<LabelGroup> => {
    try {
      return new Set((localStorage.getItem(KEY) ?? '').split(' ').filter(isLabelGroup))
    } catch {
      return new Set()
    }
  },
  (ctx, off: ReadonlySet<LabelGroup>) => {
    try {
      if (off.size) localStorage.setItem(KEY, [...off].join(' '))
      else localStorage.removeItem(KEY)
    } catch {
      // It still holds until the page is left.
    }
    ctx.setSelf(off)
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:labels-off'))
