import { Atom } from 'effect/reactivity'
import type { Intervention, SiteId } from '../twin/model'

/** Only the Corridor page's registry retains this work between views. */
export type Branch = 'A' | 'B'
type Saved = { name: string; site: SiteId; items: Intervention[] }
type Resume = { site: SiteId; time: number; nextId: number }

export const branchAtom = Atom.make<Branch>('A').pipe(Atom.keepAlive, Atom.withLabel('corridor:branch'))
export const branchesAtom = Atom.make<Record<string, Record<Branch, Intervention[]>>>({}).pipe(
  Atom.keepAlive,
  Atom.withLabel('corridor:branches'),
)
export const savedAtom = Atom.make<Saved[]>([]).pipe(Atom.keepAlive, Atom.withLabel('corridor:saved'))
export const resumeAtom = Atom.make<Resume | null>(null).pipe(Atom.keepAlive, Atom.withLabel('corridor:resume'))

/** The two transmission studies have their own clocks, supports and condition IDs. */
export type Plans = Record<string, { method: string; time: string }>
const perLine = <T>(name: string, initial: T) =>
  Atom.family((line: string) => Atom.make(initial).pipe(Atom.keepAlive, Atom.withLabel(`corridor:${line}:${name}`)))

export const lineStepAtom = perLine<number | null>('step', null)
export const lineConditionAtom = perLine<string | null>('condition', null)
export const lineTowerAtom = perLine<number | null>('tower', null)
export const linePinsAtom = perLine<string[]>('pins', [])
export const lineAcknowledgedAtom = perLine<string[]>('acknowledged', [])
export const linePlansAtom = perLine<Plans>('plans', {})

/** Return from a site study to the exact span or pass that supplied its centre. */
export const observationIndexAtom = Atom.family((mode: 'lidar' | 'fire') =>
  Atom.make<number>(mode === 'lidar' ? 2 : 0).pipe(Atom.keepAlive, Atom.withLabel(`corridor:${mode}:index`)),
)
