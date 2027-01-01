import type { StudyReply } from '../useStudyWorker'
import { compareAreas, type AreaInput, type AreaReport } from './areaReport'

self.onmessage = ({ data }: MessageEvent<AreaInput>) => {
  self.postMessage({ result: compareAreas(data) } satisfies StudyReply<AreaReport>)
}
