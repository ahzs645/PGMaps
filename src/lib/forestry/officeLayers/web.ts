/**
 * The office layers one planner connected, as every forestry tool in this browser reads them. The
 * addresses are kept under `pgmaps-office-layers`. A server's key is held for the visit only.
 */
import * as Effect from 'effect/Effect'
import * as Stream from 'effect/Stream'
import { Atom } from 'effect/reactivity'
import { readFailure, readStates, readWithProgress } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch } from '@/lib/state/services'
import { useAppAtomSet, useAppAtomValue } from '@/lib/state/web/appRegistry'
import type { RawFeature } from '../wfsReads'
import { parseLayers, type FoundLayer, type OfficeLayer } from './model'
import { findLayers, readOffice, ServerFailure, type Bounds } from './server'

const STORE = 'pgmaps-office-layers'
function kept(): OfficeLayer[] {
  try {
    return parseLayers(JSON.parse(localStorage.getItem(STORE) ?? '[]'))
  } catch {
    return []
  }
}
export const officeLayersAtom = Atom.writable(
  (get): OfficeLayer[] => {
    const follow = (e: StorageEvent) => {
      if (e.key === STORE || e.key === null) get.setSelf(kept())
    }
    window.addEventListener('storage', follow)
    get.addFinalizer(() => window.removeEventListener('storage', follow))
    return kept()
  },
  (ctx, next: OfficeLayer[]) => {
    const value = parseLayers(next)
    try {
      localStorage.setItem(STORE, JSON.stringify(value))
    } catch {
      // A browser that keeps nothing keeps them for this visit.
    }
    ctx.setSelf(value)
  },
).pipe(Atom.keepAlive, Atom.withLabel('forestry:office-layers'))
export const useOfficeLayers = () => useAppAtomValue(officeLayersAtom)
export const useSetOfficeLayers = () => useAppAtomSet(officeLayersAtom)

/** Keys by server, in memory: a reload asks for them again. */
const keys = new Map<string, string>()
const serverOf = (url: string) => new URL(url).origin
export function holdKey(url: string, key: string) {
  if (key.trim()) keys.set(serverOf(url), key.trim())
}
const keyFor = (url: string) => keys.get(serverOf(url))

export type FindState =
  | { status: 'idle' | 'asking' }
  | { status: 'found'; layers: FoundLayer[] }
  | { status: 'failed'; failed: string; needsKey: boolean }
/** What a pasted address holds. */
export const findAtom = toolRuntime
  .fn(({ url, key }: { url: string; key?: string }) =>
    Stream.concat(
      Stream.succeed<FindState>({ status: 'asking' }),
      Stream.fromEffect(
        Effect.gen(function* () {
          const { fetch } = yield* Fetch
          return yield* Effect.promise(async (signal): Promise<FindState> => {
            try {
              return { status: 'found', layers: await findLayers(url, { fetch, key, signal }) }
            } catch (e) {
              return {
                status: 'failed',
                failed: e instanceof Error ? e.message : 'That address could not be read.',
                needsKey: e instanceof ServerFailure && e.needsKey,
              }
            }
          })
        }),
      ),
    ),
  )
  .pipe(Atom.withLabel('forestry:office-find'))

export interface OfficeRead {
  status: 'read' | 'part' | 'failed'
  features: RawFeature[]
  failed?: string
}
/** Each connected layer round a place, handed over as it arrives. One that fails says why and stops nothing else. */
export const officeReadAtom = toolRuntime
  .fn(({ layers, bounds }: { layers: readonly OfficeLayer[]; bounds: Bounds }) =>
    readStates({
      first: {} as Record<string, OfficeRead>,
      read: Effect.gen(function* () {
        const { fetch } = yield* Fetch
        return readWithProgress<Record<string, OfficeRead>, Record<string, OfficeRead>, ReturnType<typeof readFailure>>(
          async (signal, onProgress) => {
            let now: Record<string, OfficeRead> = {}
            await Promise.all(
              layers.map(async (layer) => {
                const read = await readOffice(layer, bounds, { fetch, key: keyFor(layer.url), signal }).then(
                  ({ features, part }): OfficeRead => ({ status: part ? 'part' : 'read', features }),
                  (e: unknown): OfficeRead => {
                    signal.throwIfAborted()
                    return {
                      status: 'failed',
                      features: [],
                      failed: e instanceof Error ? e.message : 'The server could not be read.',
                    }
                  },
                )
                onProgress((now = { ...now, [layer.id]: read }))
              }),
            )
            return now
          },
          readFailure,
        )
      }),
      progress: (reads) => reads,
      done: (reads) => reads,
      failed: () => ({}) as Record<string, OfficeRead>,
    }).pipe(Stream.withSpan('forestry:office-read')),
  )
  .pipe(Atom.withLabel('forestry:office-read'))
