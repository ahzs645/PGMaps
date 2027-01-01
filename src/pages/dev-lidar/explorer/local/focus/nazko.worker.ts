import type { PlotResponse } from '../../load.worker'
import { loadNazkoFocus, type NazkoFocus } from './nazko'

self.onmessage = async ({ data }: MessageEvent<NazkoFocus>) => {
  try {
    const cloud = await loadNazkoFocus(data)
    const buffers: ArrayBuffer[] = []
    for (const object of [cloud, ...cloud.models]) {
      for (const value of Object.values(object))
        if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) buffers.push(value.buffer)
    }
    self.postMessage({ cloud } satisfies PlotResponse, { transfer: buffers })
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : 'Unable to open this Nazko detail square.',
    } satisfies PlotResponse)
  }
}
