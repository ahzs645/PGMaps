/**
 * The score builder's control state with its undo history: the reducer's state now, the states an
 * undo goes back to and the states a redo goes forward to. Pure: the state atom
 * (`state/controls.ts`) holds a `ControlHistory`, and these functions are how it changes. The
 * rules are the ones `useScoreBuilderState` kept in refs before: a snapshot is taken just before
 * an action that changes the index's composition, a slider drag on one metric is one step, and at
 * most `UNDO_HISTORY_LIMIT` steps are kept.
 */
import type { ScoreMetricKey } from '../types'
import {
  scoreBuilderReducer,
  type ScoreBuilderAction,
  type ScoreBuilderControlState,
} from '../hooks/scoreBuilderReducer'

export const UNDO_HISTORY_LIMIT = 50
/** Slider drags emit a burst of setWeight actions; treat same-metric edits inside this window as one step. */
export const WEIGHT_COALESCE_MS = 1200

/** Actions that change the index composition and therefore deserve an undo step. */
export const HISTORY_ACTION_TYPES: ReadonlySet<ScoreBuilderAction['type']> = new Set<ScoreBuilderAction['type']>([
  'setBoundarySource',
  'setRegionLevel',
  'setWeight',
  'addMetric',
  'applyExample',
  'applyPreset',
  'applyShareState',
  'createCustomMetric',
  'removeCustomMetric',
  'toggleDataSource',
  'enableDataSource',
  'toggleNetwork',
  'setSelectedNetworks',
  'toggleScoreFilter',
  'setMethodSettings',
])

export interface ControlHistory {
  readonly present: ScoreBuilderControlState
  /** Oldest first: an undo takes the last. */
  readonly past: readonly ScoreBuilderControlState[]
  /** An undo puts the state it left here; a redo takes the last. */
  readonly future: readonly ScoreBuilderControlState[]
  /** The last weight edit, while a drag on the same metric may still be one step. */
  readonly lastWeightEdit: { readonly metric: ScoreMetricKey; readonly time: number } | null
}

export function startHistory(present: ScoreBuilderControlState): ControlHistory {
  return { present, past: [], future: [], lastWeightEdit: null }
}

/**
 * Applies `action` with no undo step, whatever its type: the share link's state, a quick preset,
 * the monitors' networks and every view-only action (selection, search, lens metrics).
 */
export function applyAction(history: ControlHistory, action: ScoreBuilderAction): ControlHistory {
  const present = scoreBuilderReducer(history.present, action)
  return present === history.present ? history : { ...history, present }
}

/**
 * Applies `action`, first keeping the state it changes as an undo step when its type is one of
 * `HISTORY_ACTION_TYPES`, unless it is a weight edit continuing a drag on the same metric within
 * `WEIGHT_COALESCE_MS` of the last (`now` is the time of the edit, in ms).
 */
export function dispatchAction(history: ControlHistory, action: ScoreBuilderAction, now: number): ControlHistory {
  if (!HISTORY_ACTION_TYPES.has(action.type)) return applyAction(history, action)
  const last = history.lastWeightEdit
  const coalesce = action.type === 'setWeight' && last?.metric === action.metric && now - last.time < WEIGHT_COALESCE_MS
  const lastWeightEdit = action.type === 'setWeight' ? { metric: action.metric, time: now } : null
  const present = scoreBuilderReducer(history.present, action)
  if (coalesce) return { ...history, present, lastWeightEdit }
  const past = [...history.past, history.present]
  if (past.length > UNDO_HISTORY_LIMIT) past.shift()
  return { present, past, future: [], lastWeightEdit }
}

export function undo(history: ControlHistory): ControlHistory {
  const previous = history.past.at(-1)
  if (!previous) return history
  return {
    present: scoreBuilderReducer(history.present, { type: 'restoreState', state: previous }),
    past: history.past.slice(0, -1),
    future: [...history.future, history.present],
    lastWeightEdit: null,
  }
}

export function redo(history: ControlHistory): ControlHistory {
  const next = history.future.at(-1)
  if (!next) return history
  return {
    present: scoreBuilderReducer(history.present, { type: 'restoreState', state: next }),
    past: [...history.past, history.present],
    future: history.future.slice(0, -1),
    lastWeightEdit: null,
  }
}
