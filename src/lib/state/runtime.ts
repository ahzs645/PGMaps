/**
 * The runtime every tool's effectful atoms run on (`docs/state-atoms.md`, **Services**).
 *
 * `servicesAtom` holds the layer of services, and `toolRuntime` builds it once per registry: the
 * browser's by default, a test's own when its registry is made with other services. Atoms that need
 * a service are made with `toolRuntime.atom` or `toolRuntime.fn`; atoms that need none use `Atom`.
 */
import * as Layer from 'effect/Layer'
import { Atom } from 'effect/reactivity'
import { Fetch, type ToolServices } from './services'

/**
 * The browser's services. `fetch` is called through an arrow so the browser's function is never
 * called with another `this` (it refuses any but the window).
 */
export const browserServices: Layer.Layer<ToolServices> = Layer.succeed(Fetch, {
  fetch: (input, init) => globalThis.fetch(input, init),
})

/** The layer the registry's runtime is built from. A test's registry starts it with its own. */
export const servicesAtom = Atom.make<Layer.Layer<ToolServices>>(browserServices).pipe(
  Atom.keepAlive,
  Atom.withLabel('pgmaps:services'),
)

export const toolRuntime = Atom.runtime((get) => get(servicesAtom))
