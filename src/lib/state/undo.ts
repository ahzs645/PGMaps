/**
 * What an undoable state's atom and its readers share (`docs/state-atoms.md`, **An undoable state
 * as one atom**). A tool keeps its state with its undo history in one `keepAlive` atom: the present,
 * the past (oldest first) and the future (the next redo last), changed only through pure step
 * functions of its own, so each edit, undo or redo is one write that no other write can split. What
 * makes a step (which actions record one, what merges into the last, how a step is named, a drag's
 * gesture) differs by tool and stays the tool's: the Score Builder's `controlHistory.ts`, the road
 * designer's `undoHistory.ts` and `state/workspace.ts`. What is shared is what the buttons read.
 * Portable.
 */
import { Atom } from 'effect/reactivity'

/** A history as the buttons see it: anything with a past and a future. */
export interface UndoStacks {
  readonly past: readonly unknown[]
  readonly future: readonly unknown[]
}

/** Whether Undo and Redo each have a step. */
export interface UndoStatus {
  readonly canUndo: boolean
  readonly canRedo: boolean
}

export const undoStatusOf = (history: UndoStacks): UndoStatus => ({
  canUndo: history.past.length > 0,
  canRedo: history.future.length > 0,
})

export const sameUndoStatus = (a: UndoStatus, b: UndoStatus): boolean =>
  a.canUndo === b.canUndo && a.canRedo === b.canRedo

/**
 * Whether Undo and Redo have a step, derived from `history`'s atom and changing only when one of
 * the two does, so an edit that keeps both re-renders no button.
 */
export function undoStatusAtom<H>(
  history: Atom.Atom<H>,
  stacks: (value: H) => UndoStacks,
  label: string,
): Atom.Atom<UndoStatus> {
  return Atom.make((get): UndoStatus => undoStatusOf(stacks(get(history)))).pipe(
    Atom.withEquality(sameUndoStatus),
    Atom.withLabel(label),
  )
}
