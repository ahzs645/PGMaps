/**
 * BC Assessment's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): the
 * parcel review's worker, given through `ToolState`. Keep the `new Worker(new URL(…))` written out
 * here: Vite finds workers only by that literal.
 */
import type { WorkerStarter } from '@/lib/state/worker'
import { parcelReviewWorkerAtom } from './parcelReview'

const parcelReviewWorker: WorkerStarter = {
  start: () => new Worker(new URL('../bylaws/parcelBylaws.worker.ts', import.meta.url), { type: 'module' }),
}

/** The browser's workers, as `ToolState`'s initial values. */
export const bcAssessmentWorkers = [[parcelReviewWorkerAtom, parcelReviewWorker]] as const
