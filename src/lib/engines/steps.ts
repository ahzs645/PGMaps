/**
 * Work made a step at a time: a page steps it a little each frame, so a long job never holds one, or runs it through at
 * once with `finishSteps`. The two give the same answer. DOM-free.
 */
export type Steps<T> = Generator<void, T, void>

/** Runs the steps through and gives what they made. */
export function finishSteps<T>(steps: Steps<T>): T {
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}

/** Calls `part(from, to)` over 0 to `count`, `size` at a time, with a step between parts. */
export function* inParts(count: number, size: number, part: (from: number, to: number) => void): Steps<void> {
  for (let from = 0; from < count; from += size) {
    if (from > 0) yield
    part(from, Math.min(count, from + size))
  }
}
