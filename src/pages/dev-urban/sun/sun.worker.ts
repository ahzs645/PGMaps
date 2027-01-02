import { studyShade, type ShadeInput, type ShadeResponse } from './shadows'

self.onmessage = ({ data }: MessageEvent<ShadeInput>) => {
  try {
    self.postMessage({ result: studyShade(data) } satisfies ShadeResponse)
  } catch (error) {
    self.postMessage({
      error: error instanceof RangeError ? error.message : 'Could not project these footprints. Try a smaller site.',
    } satisfies ShadeResponse)
  }
}
