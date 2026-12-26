import { Atom } from 'effect/reactivity'
import type { LabelGroup } from '../campusMarks'

/** The labels a visitor can leave off the map, in the order of their switches. */
export const labelGroups: Readonly<Record<LabelGroup, string>> = {
  buildings: 'Buildings',
  rooms: 'Rooms',
  washrooms: 'Washrooms',
  parking: 'Parking, bus, bikes',
  places: 'Other places',
}
const KEY = 'pgmaps-campus-labels-off'
const isGroup = (name: string): name is LabelGroup => name in labelGroups

/** Those left off, remembered in this browser. */
export const labelsOffAtom = Atom.writable(
  (): ReadonlySet<LabelGroup> => {
    try {
      return new Set((localStorage.getItem(KEY) ?? '').split(' ').filter(isGroup))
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
