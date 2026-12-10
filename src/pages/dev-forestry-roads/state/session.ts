/**
 * The road designer's session state as atoms (`docs/state-atoms.md`): what one part of the page
 * hands another and what is kept for this visit only, never in the project file. Portable.
 *
 * - `filesDialogAtom` (the designer's registry): which Save & export output is open and shown, kept
 *   outside the page's own state so opening, closing or choosing an output renders the dialog alone
 *   (as page state each click re-rendered the charts, the cost breakdown and the plan, 59–118 ms).
 * - `planSightlinesAtom` (the designer's registry): the sightlines the Sight distance section hands
 *   the plan while it is open.
 */
import { Atom, type AtomRegistry } from 'effect/reactivity'
import type { RoadExport } from '../exportCatalog'

export type FilesDialogState = {
  /** The output the dialog was opened on, or null while it is closed. */
  output: RoadExport | null
  /** The output shown; a live lesson reads and sets it. */
  selected: RoadExport
  /** The day the dialog was opened (YYYY-MM-DD), printed while the issue stamp has no date. */
  today: string
}

export const filesDialogAtom = Atom.make<FilesDialogState>({ output: null, selected: 'project', today: '' }).pipe(
  Atom.keepAlive,
  Atom.withLabel('road-design:files-dialog'),
)

export type FilesDialogStore = {
  get: () => FilesDialogState
  subscribe: (listener: () => void) => () => void
  open: (output: RoadExport, today: string) => void
  select: (output: RoadExport) => void
  close: () => void
}

/**
 * `filesDialogAtom` in a registry as the store the page and a live lesson call: a handler reads it
 * when it runs, and a change that changes nothing keeps the state object and tells nobody.
 */
export function filesDialogStore(registry: AtomRegistry.AtomRegistry): FilesDialogStore {
  const set = (next: Partial<FilesDialogState>) => {
    const state = registry.get(filesDialogAtom)
    if (Object.entries(next).every(([key, value]) => state[key as keyof FilesDialogState] === value)) return
    registry.set(filesDialogAtom, { ...state, ...next })
  }
  return {
    get: () => registry.get(filesDialogAtom),
    subscribe: (listener) => registry.subscribe(filesDialogAtom, () => listener()),
    open: (output, today) => set({ output, selected: output, today }),
    select: (selected) => set({ selected }),
    close: () => set({ output: null }),
  }
}

/** The sightlines to draw on the plan, or null when the Sight distance section is closed or hides them. */
export const planSightlinesAtom = Atom.make<GeoJSON.FeatureCollection | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('road-design:plan-sightlines'),
)
