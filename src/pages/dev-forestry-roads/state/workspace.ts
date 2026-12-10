/**
 * The open project and its undo history as one kept-alive atom (`docs/state-atoms.md`, **A page
 * hook's `useState` cluster**; the score builder's `controlHistoryAtom` is the pattern). The rules
 * stay the pure functions they were (`undoHistory.ts`); this module only says how one edit, one
 * drag, one jump and one checkpoint move the whole timeline, so each is one write and none reads a
 * value another write has not yet reached. `useRoadWorkspace` owns the writes and keeps its return
 * shape. The timeline is generic over the project so its rules are tested without one, and holds
 * nothing for the project file: checkpoints and the history are this session's only.
 * Portable: no React, no browser global.
 */
import { Atom } from 'effect/reactivity'
import type { RoadProject } from '../types'
import {
  addCheckpoint,
  emptyHistory,
  recordStep,
  startsUndoStep,
  travel,
  type Checkpoint,
  type History,
} from '../undoHistory'

/** A drag in progress (`editGesture`): its edits make one undo step; cancelling returns to `before` with none. */
export interface Gesture<T> {
  readonly before: T
  /** The history as the drag found it, redo list included, for Escape. */
  readonly history: History<T>
  readonly lastEdit: number
  /** Whether the drag has recorded its one step yet. */
  readonly recorded: boolean
}

export interface Timeline<T> {
  readonly project: T
  readonly history: History<T>
  /** When the last remembered edit was made; 0 makes the next edit a step of its own. */
  readonly lastEdit: number
  readonly gesture: Gesture<T> | null
  /** Named states to return to within the session, newest first; never saved. */
  readonly checkpoints: readonly Checkpoint<T>[]
  /** Rises on every change of `project`: what a file save compares against. */
  readonly revision: number
}

export const startTimeline = <T>(project: T): Timeline<T> => ({
  project,
  history: emptyHistory(),
  lastEdit: 0,
  gesture: null,
  checkpoints: [],
  revision: 0,
})

export interface EditOptions {
  /** False for a change that is not an edit (opening, undo): no step, and the redo list stays. */
  readonly remember?: boolean
  readonly label?: string
  /** A button, not typing or a drag: its own step however soon after the last. */
  readonly ownStep?: boolean
  readonly at: number
}

/**
 * The timeline after `next` becomes the project. A remembered edit records a step when it starts
 * one (`startsUndoStep`), or, inside a drag, once for the whole drag however long it pauses; either
 * way it clears the redo list.
 */
export function commitEdit<T>(timeline: Timeline<T>, next: T, options: EditOptions): Timeline<T> {
  const { remember = true, label, ownStep = false, at } = options
  let { history, gesture, lastEdit } = timeline
  if (remember) {
    if (gesture) {
      if (!gesture.recorded) history = recordStep(history, timeline.project, label, at)
      gesture = { ...gesture, recorded: true }
    } else if (startsUndoStep(lastEdit, at, ownStep)) history = recordStep(history, timeline.project, label, at)
    if (history.future.length) history = { past: history.past, future: [] }
    lastEdit = at
  }
  return { ...timeline, project: next, history, gesture, lastEdit, revision: timeline.revision + 1 }
}

/** Another project opened: a fresh history, no drag and no checkpoints. */
export function openInTimeline<T>(timeline: Timeline<T>, project: T): Timeline<T> {
  return {
    ...timeline,
    project,
    history: emptyHistory(),
    gesture: null,
    checkpoints: [],
    revision: timeline.revision + 1,
  }
}

export const startGesture = <T>(timeline: Timeline<T>): Timeline<T> => ({
  ...timeline,
  gesture: {
    before: timeline.project,
    history: { past: [...timeline.history.past], future: [...timeline.history.future] },
    lastEdit: timeline.lastEdit,
    recorded: false,
  },
})

/** Keeps the drag as it stands; the next edit starts a step of its own rather than merging into it. */
export function endGesture<T>(timeline: Timeline<T>): Timeline<T> {
  const drag = timeline.gesture
  if (!drag) return timeline
  return { ...timeline, gesture: null, lastEdit: drag.recorded ? 0 : drag.lastEdit }
}

/**
 * Escape: the project as it was before the drag, the history and redo list as the drag found them,
 * and no step. The project is the very state the drag started from, never the old points committed
 * again as an edit.
 */
export function cancelGesture<T>(timeline: Timeline<T>): Timeline<T> {
  const drag = timeline.gesture
  if (!drag) return timeline
  const moved = timeline.project !== drag.before
  return {
    ...timeline,
    project: drag.before,
    history: drag.history,
    lastEdit: drag.lastEdit,
    gesture: null,
    revision: moved ? timeline.revision + 1 : timeline.revision,
  }
}

/** Undo (negative) or redo (positive) `steps` steps; null when there are not that many. */
export function travelTimeline<T>(timeline: Timeline<T>, steps: number): Timeline<T> | null {
  const moved = travel(timeline.history, timeline.project, steps)
  if (!moved) return null
  return {
    ...timeline,
    project: moved.state,
    history: moved.history,
    gesture: null,
    lastEdit: 0,
    revision: timeline.revision + 1,
  }
}

export const saveCheckpoint = <T>(timeline: Timeline<T>, checkpoint: Checkpoint<T>): Timeline<T> => ({
  ...timeline,
  checkpoints: addCheckpoint(timeline.checkpoints, checkpoint),
})

/** Returns to a checkpoint as one undoable step of its own, which the next edit does not merge into. */
export function restoreCheckpoint<T>(timeline: Timeline<T>, state: T, label: string, at: number): Timeline<T> {
  return { ...commitEdit({ ...timeline, lastEdit: 0 }, state, { label, at }), lastEdit: 0 }
}

export const deleteCheckpoint = <T>(timeline: Timeline<T>, id: string): Timeline<T> => ({
  ...timeline,
  checkpoints: timeline.checkpoints.filter((entry) => entry.id !== id),
})

/**
 * The open project's timeline. Empty until the workspace starts it with the training example; the
 * designer's `ToolState` gives each mount its own, so it lives as long as the designer is open.
 */
export const roadTimelineAtom = Atom.make<Timeline<RoadProject> | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('road-designer:timeline'),
)

/** What the page draws from the timeline. A drag starting or ending, alone, changes none of it. */
export interface ShownTimeline {
  readonly project: RoadProject
  readonly revision: number
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly checkpoints: readonly Checkpoint<RoadProject>[]
}

export const shownTimelineAtom = Atom.make((get): ShownTimeline | null => {
  const timeline = get(roadTimelineAtom)
  if (!timeline) return null
  return {
    project: timeline.project,
    revision: timeline.revision,
    canUndo: timeline.history.past.length > 0,
    canRedo: timeline.history.future.length > 0,
    checkpoints: timeline.checkpoints,
  }
}).pipe(
  Atom.withEquality(
    (a: ShownTimeline | null, b: ShownTimeline | null) =>
      a === b ||
      (a !== null &&
        b !== null &&
        a.project === b.project &&
        a.revision === b.revision &&
        a.canUndo === b.canUndo &&
        a.canRedo === b.canRedo &&
        a.checkpoints === b.checkpoints),
  ),
  Atom.withLabel('road-designer:shown-timeline'),
)
