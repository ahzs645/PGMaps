import { readCore } from './pointCodec'
export type { CorePoints } from './pointIndex'

/** The inventory and the explorer worker share the same bounded PGI1 and legacy decoders. */
export async function loadCore(url: string, legacy = /\.json(?:[?#]|$)|^data:application\/json[;,]/i.test(url)) {
  return readCore(await fetch(url, { signal: AbortSignal.timeout(45000) }), legacy)
}
