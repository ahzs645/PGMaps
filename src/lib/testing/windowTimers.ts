/**
 * Window timers for unit tests that mount browser components in Node.
 *
 * Radix Select clears its typeahead timer through `window.clearTimeout` when it unmounts. In Node
 * there is no `window`, or a test's stub has no timers, so the cleanup throws. React 18 swallowed an
 * error thrown in an unmount effect; React 19 reports it and fails the test. These give the cleanup
 * the timers it calls and nothing else, so a component that tests `typeof window` still sees a
 * window without a document, as before.
 */
const TIMERS = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] as const

type WindowTimers = Pick<typeof globalThis, (typeof TIMERS)[number]>

/** Adds the timers a stubbed window lacks, bound to Node's, and returns the stub. */
export function withWindowTimers<T extends object>(stub: T): T & WindowTimers {
  for (const name of TIMERS) {
    if (typeof (stub as Record<string, unknown>)[name] === 'function') continue
    Object.defineProperty(stub, name, {
      value: globalThis[name].bind(globalThis),
      configurable: true,
      writable: true,
    })
  }
  return stub as T & WindowTimers
}

/**
 * Gives a test file without a `window` one that holds only the timers, for the whole file. It is
 * set directly rather than through `vi.stubGlobal`, so a test that stubs `window` and calls
 * `vi.unstubAllGlobals()` puts this one back, not none.
 */
export function provideWindowTimers(): void {
  const scope = globalThis as { window?: object }
  if (scope.window === undefined) scope.window = withWindowTimers({})
  else withWindowTimers(scope.window)
}
