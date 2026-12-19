import { compareMethods, type Trial } from './compare'
self.onmessage = ({ data }: MessageEvent<Trial>) => {
  try {
    self.postMessage({ result: compareMethods(data) })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'The comparison failed.' })
  }
}
