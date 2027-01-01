import { compareGround, type GroundComparison, type GroundInput } from '../ground'
import type { StudyReply } from '../useStudyWorker'

self.onmessage = ({ data }: MessageEvent<GroundInput>) => {
  self.postMessage({ result: compareGround(data) } satisfies StudyReply<GroundComparison>)
}
