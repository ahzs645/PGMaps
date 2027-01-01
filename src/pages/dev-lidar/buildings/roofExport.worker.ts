import { buildRoofExport } from './roofExport'
import type { RoofJob, RoofReply } from './roofRequest'

self.onmessage = ({ data }: MessageEvent<RoofJob>) => {
  try {
    const output = buildRoofExport(data)
    const arrays = output.kind === 'tiles' ? [output.archive, ...Object.values(output.content)] : [output.bytes]
    self.postMessage(output, { transfer: arrays.map((a) => a.buffer as ArrayBuffer) })
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : 'Unable to export roof models.',
    } satisfies RoofReply)
  }
}
