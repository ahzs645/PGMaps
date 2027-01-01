import type { PlotResponse } from '../../load.worker'
import { decodePotree, type PotreeFiles, type PotreeOptions } from './index'

self.onmessage = async ({ data }: MessageEvent<{ files: PotreeFiles; options: PotreeOptions }>) => {
  try {
    const cloud = await decodePotree(data.files, data.options)
    const buffers: ArrayBuffer[] = []
    for (const obj of [cloud, ...cloud.models]) {
      for (const value of Object.values(obj))
        if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) buffers.push(value.buffer)
    }
    self.postMessage({ cloud } satisfies PlotResponse, { transfer: buffers })
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : 'Unable to read the selected Potree levels.',
    } satisfies PlotResponse)
  }
}
