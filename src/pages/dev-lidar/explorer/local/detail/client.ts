/** The page's side of a worker that holds an opened file. */
import type { Cloud } from '../../cloud'
import type { DetailOutline, DetailReply, DetailRequest } from './serve'
import type { DetailSource } from './source'

/** Enough to read from disk while another node decodes, and few enough that a wish taken back is never begun. */
const AT_ONCE = 2

interface Wish {
  request: number
  node: number
  signal?: AbortSignal
  resolve: (cloud: Cloud) => void
  reject: (error: unknown) => void
  drop: () => void
}
const gone = () => new DOMException('These returns are no longer wanted.', 'AbortError')

/** Takes over a worker that has answered with an outline. */
export function workerDetail(
  worker: Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror' | 'onmessageerror'>,
  { nodes, count }: DetailOutline,
): DetailSource {
  const waiting: Wish[] = []
  const running = new Map<number, Wish>()
  let requests = 0
  let ended: Error | null = null
  const send = (message: DetailRequest) => worker.postMessage(message)
  const next = () => {
    while (running.size < AT_ONCE && waiting.length) {
      const wish = waiting.shift()!
      running.set(wish.request, wish)
      send({ request: wish.request, node: wish.node })
    }
  }
  const end = (reason: Error) => {
    if (ended) return
    ended = reason
    worker.onmessage = worker.onerror = worker.onmessageerror = null
    worker.terminate()
    for (const wish of [...running.values(), ...waiting.splice(0)]) {
      wish.signal?.removeEventListener('abort', wish.drop)
      wish.reject(reason)
    }
    running.clear()
  }
  worker.onmessage = ({ data }: MessageEvent<DetailReply>) => {
    const wish = running.get(data.request)
    // The answer to an abandoned request can cross with its cancellation.
    if (!wish) return
    running.delete(data.request)
    wish.signal?.removeEventListener('abort', wish.drop)
    if ('error' in data) wish.reject(Error(data.error))
    else wish.resolve(data.cloud)
    next()
  }
  worker.onerror = () => end(Error('The file reader stopped. Open the file again to load more returns.'))
  worker.onmessageerror = () => end(Error('The decoded returns could not be received.'))
  return {
    nodes,
    count,
    load: (node, signal) =>
      new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(gone())
        if (ended) return reject(ended)
        const wish: Wish = {
          request: requests++,
          node,
          signal,
          resolve,
          reject,
          drop() {
            const at = waiting.indexOf(wish)
            if (at >= 0) waiting.splice(at, 1)
            else if (running.delete(wish.request)) send({ request: wish.request, abort: true })
            reject(gone())
            next()
          },
        }
        signal?.addEventListener('abort', wish.drop, { once: true })
        waiting.push(wish)
        next()
      }),
    release: () => end(gone()),
  }
}
