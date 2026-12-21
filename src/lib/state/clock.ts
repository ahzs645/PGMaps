/**
 * The clock as atoms read it (`docs/state-atoms.md`, **Services**). Effect's own `Clock` is the
 * service: the real one in the browser and on a phone, a fixed one in a test (`testRegistry({ now })`).
 * An atom that stamps a date reads it here, never through `new Date()`, so a test can say which day
 * it is. Portable.
 */
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'

/** A day as PGMaps records it: `YYYY-MM-DD` in this device's time zone. */
export function localDayOf(millis: number): string {
  const d = new Date(millis)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** Today, in this device's time zone, from the runtime's clock. */
export const localDay: Effect.Effect<string> = Effect.map(Clock.currentTimeMillis, localDayOf)

/** Now, as an ISO instant, from the runtime's clock. */
export const isoNow: Effect.Effect<string> = Effect.map(Clock.currentTimeMillis, (ms) => new Date(ms).toISOString())

/** A clock stopped at `millis`; it still sleeps for real, so a test's timers run. */
export function fixedClock(millis: number): Clock.Clock {
  const real = Clock.Clock.defaultValue()
  return {
    currentTimeMillisUnsafe: () => millis,
    currentTimeMillis: Effect.succeed(millis),
    currentTimeNanosUnsafe: () => BigInt(millis) * 1_000_000n,
    currentTimeNanos: Effect.succeed(BigInt(millis) * 1_000_000n),
    monotonicTimeNanosUnsafe: () => real.monotonicTimeNanosUnsafe(),
    monotonicTimeNanos: real.monotonicTimeNanos,
    sleep: (duration) => real.sleep(duration),
  }
}
