/**
 * The tree inspector's reads of original returns (`docs/state-atoms.md`, **Async reads**): the crop
 * of the selected crown, and the pinned comparisons restored when a saved review opens. Both read
 * the EPT cloud through `isolateTreeReturns`, which the hook passes in with the request (it loads
 * `maplibre-gl-lidar`), so this module stays portable and a test gives its own.
 *
 * A request is keyed by its identity (`requestAtoms`): another crown, another segmentation, a retry
 * or another set of pins is another read, and the read nobody shows any more is interrupted.
 */
import { Atom } from 'effect/reactivity'
import { DEFAULT_LOCALE } from '@/lib/format'
import { toolRuntime } from '@/lib/state/runtime'
import type { CrownFeature, TreeCrop, TreeIsolation } from '../treeIsolation'
import { progressStream, requestAtoms } from '@/lib/state/reads'
import { limitedRead, type LidarReadFailure } from './reads'

/** `isolateTreeReturns`: one crown's original returns, read from the EPT cloud. */
export type IsolateTreeReturns = (
  data: TreeIsolation,
  crown: CrownFeature,
  base: string,
  cloudUrl: string,
  signal: AbortSignal,
  onProgress: (status: string) => void,
) => Promise<TreeCrop>

export interface TreeCropRequest {
  data: TreeIsolation
  crown: CrownFeature
  base: string
  cloudUrl: string
  attempt: number
  isolate: IsolateTreeReturns
}

/** A crop as the inspector shows it: the returns once read, and what the read is doing. */
export interface TreeCropProgress {
  crop: TreeCrop | null
  status: string
}

/** The selected crown's returns (`useTreeCrop`), reporting progress: 45 s. */
export const treeCropReadAtom = requestAtoms((request: TreeCropRequest) =>
  toolRuntime
    .atom(
      progressStream<TreeCropProgress, TreeCrop, LidarReadFailure, never>(
        (emit) =>
          limitedRead(
            (signal) =>
              request.isolate(request.data, request.crown, request.base, request.cloudUrl, signal, (status) =>
                emit({ crop: null, status }),
              ),
            { timeoutMs: 45_000 },
          ),
        (crop) => ({
          crop,
          status: `${crop.points.length.toLocaleString(DEFAULT_LOCALE)} cropped original returns`,
        }),
      ),
    )
    .pipe(Atom.withLabel(`lidar:tree-crop:${request.crown.properties.id}`)),
)

/** Most returns the restored comparisons hold together. */
export const COMPARISON_RETURN_BUDGET = 150_000

/**
 * The crops kept for the inspector's pinned comparisons, by review (the inspection's storage key):
 * the selected crown's crop and every pinned one, for the workspace's life.
 */
export const pinnedCropsAtom = Atom.family((key: string) =>
  Atom.make<ReadonlyMap<string, TreeCrop>>(new Map()).pipe(Atom.keepAlive, Atom.withLabel(`lidar:pinned-crops:${key}`)),
)

export interface PinRestoreRequest {
  data: TreeIsolation
  /** The inspection's storage key, which names its crops (`pinnedCropsAtom`). */
  key: string
  pins: readonly string[]
  base: string
  cloudUrl: string
  isolate: IsolateTreeReturns
}

/**
 * Restores the pinned comparisons a saved review names, one at a time, reading only the crops not
 * already kept, within `COMPARISON_RETURN_BUDGET` returns: 120 s in all. Its value is the message to
 * show, as the hook's `setMessage` calls were.
 */
export const pinRestoreAtom = requestAtoms((request: PinRestoreRequest) =>
  toolRuntime
    .atom((get) => {
      const cropsAtom = pinnedCropsAtom(request.key)
      const restore = (emit: (message: string) => void) =>
        limitedRead(
          async (signal) => {
            // The atom starts when the page renders; the page keeps the crop it just read in an
            // effect after that. Wait a task so a pin of the crop on screen finds it, not the cloud.
            await new Promise((resolve) => setTimeout(resolve, 0))
            if (signal.aborted) return null
            let count = 0
            for (const id of request.pins) {
              let next = get.once(cropsAtom).get(id)
              if (!next) {
                const crown = request.data.crowns.features.find((f) => f.properties.id === id)
                if (!crown) continue
                emit(`Restoring comparison ${id}…`)
                next = await request.isolate(request.data, crown, request.base, request.cloudUrl, signal, () => {})
              }
              if (signal.aborted) return null
              if (count + next.points.length > COMPARISON_RETURN_BUDGET)
                return 'Comparison return budget reached. Remove a pin to restore another.'
              count += next.points.length
              const restored = next
              get.set(cropsAtom, new Map(get.once(cropsAtom)).set(id, restored))
            }
            return 'Review and comparison IDs saved. Source points fetched only when needed.'
          },
          {
            timeoutMs: 120_000,
            failed: (error) => `Comparison restore failed: ${String(error)}. Remove/re-pin to retry.`,
          },
        )
      return progressStream<string | null, string | null, LidarReadFailure, never>(restore, (message) => message)
    })
    .pipe(Atom.withLabel(`lidar:pin-restore:${request.key}`)),
)
