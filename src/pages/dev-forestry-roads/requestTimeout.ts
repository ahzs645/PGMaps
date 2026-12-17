/**
 * Runs one request with its own time limit, aborted too when `signal` is: a hung read must leave time
 * for the next. (No `AbortSignal.timeout`/`any`: this module stays portable.)
 */
export async function withTimeout<A>(
  run: (signal: AbortSignal) => Promise<A>,
  signal: AbortSignal | undefined,
  ms: number,
  timedOut: string,
): Promise<A> {
  const controller = new AbortController()
  const stop = () => controller.abort()
  signal?.addEventListener('abort', stop, { once: true })
  let expired = false
  const timer = setTimeout(() => {
    expired = true
    controller.abort()
  }, ms)
  try {
    return await run(controller.signal)
  } catch (error) {
    throw expired ? Error(timedOut) : error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}
