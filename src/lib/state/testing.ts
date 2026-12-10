/**
 * Registries for unit tests and for code outside React (`docs/state-atoms.md`, **Tests**). A test
 * gives the capabilities as services and reads atoms as the page would, with no React.
 */
import * as Cause from 'effect/Cause'
import * as Layer from 'effect/Layer'
import { AsyncResult, AtomRegistry, type Atom } from 'effect/reactivity'
import { servicesAtom } from './runtime'
import { Fetch, type FetchFn, type ToolServices } from './services'

/** A registry with the given services (none by default: a read that needs one fails the test). */
export function testRegistry(
  options: {
    fetch?: (url: string, init?: RequestInit) => Promise<unknown>
    services?: Layer.Layer<ToolServices>
    initialValues?: ReadonlyArray<readonly [Atom.Atom<unknown>, unknown]>
  } = {},
): AtomRegistry.AtomRegistry {
  const services =
    options.services ??
    Layer.succeed(Fetch, {
      fetch: (options.fetch ??
        (() => Promise.reject(Error('This test gave no fetch.')))) as unknown as FetchFn,
    })
  return AtomRegistry.make({ initialValues: [...(options.initialValues ?? []), [servicesAtom, services]] })
}

/**
 * Waits for an effectful atom to settle and returns its result, keeping it mounted meanwhile as a
 * reader on the page would.
 */
export async function settled<A, E>(
  registry: AtomRegistry.AtomRegistry,
  atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
): Promise<AsyncResult.AsyncResult<A, E>> {
  const release = registry.mount(atom)
  try {
    return await new Promise((resolve) => {
      const check = (result: AsyncResult.AsyncResult<A, E>) => {
        if (AsyncResult.isInitial(result) || result.waiting) return false
        resolve(result)
        return true
      }
      if (check(registry.get(atom))) return
      const stop = registry.subscribe(atom, (result) => {
        if (check(result)) queueMicrotask(stop)
      })
    })
  } finally {
    release()
  }
}

/** The settled value, or the test fails with the atom's error. */
export async function settledValue<A, E>(
  registry: AtomRegistry.AtomRegistry,
  atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
): Promise<A> {
  const result = await settled(registry, atom)
  if (AsyncResult.isSuccess(result)) return result.value
  throw AsyncResult.isFailure(result) ? Cause.squash(result.cause) : Error('The atom did not settle.')
}
