/**
 * A debounced run (`docs/state-atoms.md`, **A run that waits for quiet**): wait, then run. In a
 * function atom, writing it again interrupts the wait or the run still going (its `signal` aborts,
 * its worker is terminated), so only the latest write's run finishes; in an effect atom, a change to
 * what it reads does the same. That is the cleared timer and the aborted request of a hand-written
 * debounce, with nothing to clear. The road designer's edited-layout check (`editCheckRunAtom`,
 * `dev-forestry-roads/state/cableLayout.ts`, `EDIT_CHECK_DELAY_MS`) and the legal review's save
 * (`reviewSaveAtom`, `SAVE_DELAY_MS`). The wait is the runtime's clock, a real one even in a test
 * that fixes the time (`fixedClock`). Portable.
 */
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'

/** `run` once `ms` milliseconds have passed; `waited`, if given, runs between the two (a "checking" state). */
export const afterQuiet = <A, E, R>(
  ms: number,
  run: Effect.Effect<A, E, R>,
  waited: Effect.Effect<void> = Effect.void,
): Effect.Effect<A, E, R> => Effect.sleep(Duration.millis(ms)).pipe(Effect.andThen(waited), Effect.andThen(run))
