import MatchWorker from './fieldMatch.worker?worker&inline'
import type { Match } from './matchTypes'
export const webMatch: Match = (input, signal, progress) =>
  new Promise((resolve, reject) => {
    const worker = new MatchWorker()
    const stop = () => {
      worker.terminate()
      signal.removeEventListener('abort', abort)
    }
    const abort = () => {
      stop()
      reject(Error('Cancelled'))
    }
    if (signal.aborted) return abort()
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }) => {
      if (data.progress !== undefined) return progress(data.progress)
      stop()
      if (data.error) reject(Error(data.error))
      else resolve(data.suggestion)
    }
    worker.onerror = () => {
      stop()
      reject(Error('Cannot start the local skyline search.'))
    }
    worker.postMessage(input, [input.pixels.data.buffer as ArrayBuffer])
  })
