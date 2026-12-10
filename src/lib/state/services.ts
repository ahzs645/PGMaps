/**
 * The capabilities PGMaps' asynchronous code is given (`docs/state-atoms.md`, **Services**). A
 * calculation module still takes `fetch` (or a raster reader, jsPDF…) as an argument and touches no
 * DOM or network itself; the atom that calls it takes the capability from these services, and a test
 * gives its own through `testRegistry({ services })`.
 *
 * DOM-free: the browser's implementation is built in `runtime.ts`, never here.
 */
import * as Context from 'effect/Context'

/** `fetch` as PGMaps' modules take it. */
export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>

/** The network. Every atom that reads one takes `fetch` from here, never from `globalThis`. */
export class Fetch extends Context.Service<Fetch, { readonly fetch: FetchFn }>()('pgmaps/Fetch') {}

/** Every service a tool's atoms may ask for. Add a capability here, then its browser layer in `runtime.ts`. */
export type ToolServices = Fetch
