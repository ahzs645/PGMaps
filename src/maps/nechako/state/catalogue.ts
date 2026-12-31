/**
 * The bundled public snapshot several panels read (`docs/state-atoms.md`, **Async reads**). Portable.
 *
 * The showcase manifest (Showcase and Data inventory), the public project index (Community projects
 * and Search) and Search's collections were each read again by every panel that showed them, on every
 * tab switch and on every remount keyed to the session. They are files of this build, so each is read
 * once a visit, shared by every panel, and kept when the panel goes (`keepAlive`). Retry reads again
 * (`registry.refresh`). A read is not tied to a panel, so leaving one does not abort it; the files do
 * not change within a visit, so nothing ever supersedes one.
 *
 * Search's layer catalogue reads `services.json` and then every service's capabilities. Each service
 * that fails is listed by name with its reason, as before; the others still give their layers.
 */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import type { PortalSource, WmsCapabilities } from '../data/portalTypes'
import { nechakoReadsAtom } from './workspace'

const asError = (reason: unknown) => (reason instanceof Error ? reason : Error(String(reason)))

/** A bundled snapshot file by its name under the snapshot (`manifest.json`, `public-projects/index.json`). */
export const snapshotFileAtom = Atom.family((name: string) =>
  Atom.make((get) => {
    const reads = get(nechakoReadsAtom)
    return Effect.tryPromise({
      try: (signal) => reads.json(`${reads.showcaseBase}${name}`, signal),
      catch: asError,
    })
  }).pipe(Atom.keepAlive, Atom.withLabel(`nechako:snapshot:${name}`)),
)

export const SNAPSHOT_SERVICES = 'services.json'

export interface SnapshotLayers {
  /** Each service read, with its capabilities, in `services.json` order. */
  readonly services: readonly { source: PortalSource; capabilities: WmsCapabilities }[]
  /** `<service name>: <reason>` for each service whose capabilities did not read. */
  readonly failures: readonly string[]
}

/** Every snapshot service's layers, for Search. Fails only when `services.json` does. */
export const snapshotLayersAtom = Atom.make((get) =>
  Effect.gen(function* () {
    const reads = get(nechakoReadsAtom)
    const listed = (yield* get.result(snapshotFileAtom(SNAPSHOT_SERVICES))) as { source: PortalSource }[]
    const results = yield* Effect.forEach(
      listed,
      (entry) =>
        Effect.tryPromise({
          try: (signal) => reads.capabilities(entry.source, signal),
          catch: (reason) => reason,
        }).pipe(Effect.result),
      { concurrency: 'unbounded' },
    )
    const services: { source: PortalSource; capabilities: WmsCapabilities }[] = []
    const failures: string[] = []
    results.forEach((result, i) => {
      if (result._tag === 'Success') services.push({ source: listed[i].source, capabilities: result.success })
      else failures.push(`${listed[i].source.name}: ${String(result.failure)}`)
    })
    return { services, failures } satisfies SnapshotLayers
  }),
).pipe(Atom.keepAlive, Atom.withLabel('nechako:snapshot-layers'))
