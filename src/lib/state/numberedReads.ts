/**
 * Reads numbered as they are asked (`docs/state-atoms.md`, **A read a panel joins**). A state that
 * many panels share and that reads again on its own (on focus, on a change, when a panel joins)
 * numbers each read, aborts the one still going when it asks the next, and records which read its
 * answer came from. A panel that mounts later can then ignore every answer asked before it, as its
 * own read on mount did: `answeredSince(state, first)`, with `first` from `useJoinedRead`
 * (`web/hooks.ts`). Nechako's portal status (`maps/nechako/state/portalSession.ts`) is the first.
 * Portable.
 */

/** What a numbered read's state carries. */
export interface NumberedRead {
  /** Reads asked so far: the read now going (or last asked) is number `asked`. */
  readonly asked: number
  /** Which read the answer shown came from, 0 before any. */
  readonly answerOf: number
}

/** Whether the state holds an answer to read `first` or a later one. */
export const answeredSince = (state: NumberedRead, first: number): boolean =>
  state.answerOf > 0 && state.answerOf >= first

export interface NumberedReads {
  /** Asks the next read: aborts the one still going, and gives this one's number and signal. */
  readonly next: () => { readonly number: number; readonly signal: AbortSignal }
  /** Aborts the read still going, if any. */
  readonly stop: () => void
  /** Reads asked so far. */
  readonly asked: () => number
}

/** The numbering for one state's reads. An answer whose `signal` was aborted is never taken. */
export function numberedReads(): NumberedReads {
  let asked = 0
  let reading: AbortController | undefined
  const stop = () => {
    reading?.abort()
    reading = undefined
  }
  return {
    next: () => {
      stop()
      const controller = new AbortController()
      reading = controller
      return { number: ++asked, signal: controller.signal }
    },
    stop,
    asked: () => asked,
  }
}
