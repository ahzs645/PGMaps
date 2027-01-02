import type { StudyReply } from '../useStudyWorker'
import type { ConstraintInput } from './model'
import { clipConstraints, type ConstraintResult } from './overlay'

self.onmessage = ({ data }: MessageEvent<ConstraintInput>) => {
  try {
    self.postMessage({ result: clipConstraints(data) } satisfies StudyReply<ConstraintResult>)
  } catch (error) {
    self.postMessage({
      error:
        error instanceof RangeError ? error.message : 'Could not clip these planning polygons. Try a smaller site.',
    } satisfies StudyReply<ConstraintResult>)
  }
}
