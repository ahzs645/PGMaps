import type { StudyReply } from '../useStudyWorker'
import { groundExposure, type ExposureInput, type ExposureResult } from './exposure'

self.onmessage = ({ data }: MessageEvent<ExposureInput>) => {
  try {
    self.postMessage({ result: groundExposure(data) } satisfies StudyReply<ExposureResult>)
  } catch (error) {
    self.postMessage({
      error: error instanceof RangeError ? error.message : 'Could not measure ground sun. Try a smaller site.',
    } satisfies StudyReply<ExposureResult>)
  }
}
