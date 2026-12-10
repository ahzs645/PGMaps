/**
 * The score builder's control state as atoms (`docs/state-atoms.md`, **A page hook's `useState`
 * cluster**). One `keepAlive` atom holds the reducer's state with its undo history
 * (`ControlHistory`, `lib/controlHistory.ts`); the reducer and its actions stay plain. Each lab's
 * mount starts it from its address through `ToolState` (`state/web.ts`), so a lab never sees
 * another's history. Portable: no React, no browser global.
 *
 * What stays out: the address (`useScoreBuilderState` writes it from this state, building on
 * `window.location.search`), and the page's own UI state (panels, dialogs, the baseline).
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { applyAction, startHistory, type ControlHistory } from '../lib/controlHistory'
import { decodeScoreBuilderShareState, type ScoreBuilderShareState } from '../lib/shareState'
import { createInitialScoreBuilderState, type ScoreBuilderControlState } from '../hooks/scoreBuilderReducer'

/** The state and its undo history. `ToolState` gives each mount its own, read from its address. */
export const controlHistoryAtom = Atom.make<ControlHistory>(
  startHistory(createInitialScoreBuilderState(new URLSearchParams(), 'index')),
).pipe(Atom.keepAlive, Atom.withLabel('scorebuilder:control-history'))

/** The control state now. */
export const controlStateAtom = Atom.make((get): ScoreBuilderControlState => get(controlHistoryAtom).present).pipe(
  Atom.withLabel('scorebuilder:control-state'),
)

export interface HistoryStatus {
  readonly canUndo: boolean
  readonly canRedo: boolean
}

/** Whether Undo and Redo have a step, changing only when one of the two does. */
export const historyStatusAtom = Atom.make((get): HistoryStatus => {
  const { past, future } = get(controlHistoryAtom)
  return { canUndo: past.length > 0, canRedo: future.length > 0 }
}).pipe(
  Atom.withEquality((a: HistoryStatus, b: HistoryStatus) => a.canUndo === b.canUndo && a.canRedo === b.canRedo),
  Atom.withLabel('scorebuilder:history-status'),
)

/** The share link's token (`s`) the page was opened with, if any; read once, at mount. */
export const shareTokenAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('scorebuilder:share-token'),
)

/**
 * Decodes the share link's token and applies it over the state as it stands when it arrives, with
 * no undo step, as the page's effect did. A token that does not decode, or a share of another
 * version, changes nothing. It runs once a mount (`keepAlive`), so a remount in StrictMode does not
 * apply it twice; leaving the page before it arrives interrupts it.
 */
export const shareLinkAppliedAtom = Atom.make((get) => {
  const token = get(shareTokenAtom)
  if (!token) return Effect.succeed<ScoreBuilderShareState | null>(null)
  return Effect.tryPromise(() => decodeScoreBuilderShareState(token)).pipe(
    Effect.map((share): ScoreBuilderShareState | null => {
      if (share.version !== 1) return null
      get.registry.update(controlHistoryAtom, (history) => applyAction(history, { type: 'applyShareState', share }))
      return share
    }),
    // Malformed share tokens should not block the regular score builder.
    Effect.orElseSucceed(() => null),
  )
}).pipe(Atom.keepAlive, Atom.withLabel('scorebuilder:share-link-applied'))
