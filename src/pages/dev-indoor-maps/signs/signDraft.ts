/**
 * Changes to `sign-designs.json` before they are saved: the steps for Undo, what differs from the file, and what becomes of
 * them when the file moved on meanwhile. No DOM and no network.
 */
import { designProblems, formatDesigns, type SignDesign } from './signArt.ts'

export type Designs = readonly SignDesign[]
export interface SignSteps {
  past: readonly Designs[]
  now: Designs
  future: readonly Designs[]
  /** What the last step is about. The next one about the same joins it, as in a drag or while someone types. */
  field?: string
}
const STEPS = 200

const textOf = (design: SignDesign) => formatDesigns([design])
const known = new WeakMap<SignDesign, string>()
/** As the file would have it. A design never changes in place, so each is written once. */
function written(design: SignDesign) {
  let text = known.get(design)
  if (text === undefined) known.set(design, (text = textOf(design)))
  return text
}
export const sameDesign = (a?: SignDesign, b?: SignDesign) => a === b || (!!a && !!b && written(a) === written(b))

export interface SignChange {
  id: string
  name: string
  did: 'added' | 'changed' | 'removed'
}
export function signChanges(file: Designs, now: Designs): SignChange[] {
  const before = new Map(file.map((design) => [design.id, design]))
  const after = new Set(now.map(({ id }) => id))
  return [
    ...now.flatMap((design): SignChange[] => {
      const was = before.get(design.id)
      return sameDesign(was, design) ? [] : [{ id: design.id, name: design.name, did: was ? 'changed' : 'added' }]
    }),
    ...file.filter(({ id }) => !after.has(id)).map(({ id, name }): SignChange => ({ id, name, did: 'removed' })),
  ]
}

export const startSigns = (now: Designs): SignSteps => ({ past: [], now, future: [] })
export function changeSigns(steps: SignSteps, next: Designs, field?: string): SignSteps {
  if (next === steps.now || !signChanges(steps.now, next).length) return steps
  if (field && field === steps.field && steps.past.length) return { ...steps, now: next, future: [] }
  return { past: [...steps.past, steps.now].slice(-STEPS), now: next, future: [], field }
}
export function undoSigns({ past, now, future }: SignSteps): SignSteps {
  const last = past.at(-1)
  return last ? { past: past.slice(0, -1), now: last, future: [now, ...future] } : { past, now, future }
}
export function redoSigns({ past, now, future }: SignSteps): SignSteps {
  const [next, ...rest] = future
  return next ? { past: [...past, now], now: next, future: rest } : { past, now, future }
}

/** The changes from `was` to `now`, made to a newer `file`. `both` names those that were changed in the two of them. */
export function ontoSigns(was: Designs, now: Designs, file: Designs): { designs: Designs; both: string[] } {
  const own = new Map(signChanges(was, now).map((change) => [change.id, change]))
  const theirs = new Set(signChanges(was, file).map(({ id }) => id))
  const mine = new Map(now.map((design) => [design.id, design]))
  const here = new Set(file.map(({ id }) => id))
  const designs = [
    ...file.flatMap((design) => (own.has(design.id) ? (mine.get(design.id) ?? []) : design)),
    ...now.filter(({ id }) => own.has(id) && !here.has(id)),
  ]
  const apart = new Set(signChanges(file, designs).map(({ id }) => id))
  return {
    designs,
    both: [...own.values()].filter(({ id }) => theirs.has(id) && apart.has(id)).map(({ name }) => name),
  }
}
/** Designs of another file over those here. What it leaves out stays. */
export function takeSigns(now: Designs, incoming: Designs): Designs {
  const theirs = new Map(incoming.map((design) => [design.id, design]))
  const here = new Set(now.map(({ id }) => id))
  return [...now.map((design) => theirs.get(design.id) ?? design), ...incoming.filter(({ id }) => !here.has(id))]
}

/** What has to be put right before the file can be saved. `uses` are the ids that something on campus is drawn with. */
export function signProblems(designs: Designs, uses: ReadonlySet<string>): { id: string; message: string }[] {
  const ids = new Set(designs.map(({ id }) => id))
  return [
    ...designs.flatMap((design) => designProblems(design).map((message) => ({ id: design.id, message }))),
    ...designs
      .filter(({ back }) => back !== undefined && !ids.has(back))
      .map(({ id, back }) => ({ id, message: `There is no sign “${back}” for its other side.` })),
    ...[...uses].filter((id) => !ids.has(id)).map((id) => ({ id, message: 'A sign on campus is drawn with it.' })),
  ]
}
/** An id for a copy: the same with the next free number. */
export function freshSignId(designs: Designs, like: string) {
  const ids = new Set(designs.map(({ id }) => id))
  const stem = like.replace(/-\d+$/, '')
  let n = 2
  while (ids.has(`${stem}-${n}`)) n++
  return `${stem}-${n}`
}
