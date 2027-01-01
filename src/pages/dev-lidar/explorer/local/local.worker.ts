import { createLazPerf } from 'laz-perf'
import { decodeLocal, type FileOptions } from './localCloud'
import type { PlotResponse } from '../load.worker'

self.onmessage = async ({ data }: { data: { file: File; options: FileOptions; wasmUrl: string } }) => {
  try {
    const cloud = await decodeLocal(data.file, data.options, () => createLazPerf({ locateFile: () => data.wasmUrl }))
    const buffers: ArrayBuffer[] = []
    for (const obj of [cloud, ...cloud.models])
      for (const field of Object.values(obj))
        if (ArrayBuffer.isView(field) && field.buffer instanceof ArrayBuffer) buffers.push(field.buffer)
    self.postMessage({ cloud } satisfies PlotResponse, { transfer: buffers })
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : 'The LAS/LAZ file could not be read.',
    } satisfies PlotResponse)
  }
}
