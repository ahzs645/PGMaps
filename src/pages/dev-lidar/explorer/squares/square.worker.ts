import { createLazPerf } from 'laz-perf'
import type { Cloud } from '../cloud'
import { readSquare } from './ept'

export interface SquareRequest {
  id: string
  /** Folder of the published cloud, with a slash at the end. */
  base: string
  wasmUrl: string
}
export type SquareReply = { cloud: Cloud } | { error: string } | { read: number; of: number }

async function fetched(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) })
  if (!response.ok) throw Error('The published point cloud could not be reached (' + response.status + ').')
  return response.arrayBuffer()
}

self.onmessage = async ({ data: { id, base, wasmUrl } }: MessageEvent<SquareRequest>) => {
  const reply = (data: SquareReply) => self.postMessage(data)
  try {
    const cloud = await readSquare(
      id,
      (path) => fetched(base + path),
      () => createLazPerf({ locateFile: () => wasmUrl }),
      (read, of) => reply({ read, of }),
    )
    reply({ cloud })
  } catch (e) {
    // A failed request says only "Failed to fetch".
    const offline = e instanceof TypeError || (e instanceof DOMException && e.name === 'TimeoutError')
    reply({
      error: offline
        ? 'The published point cloud could not be reached. Check the connection and try again.'
        : e instanceof Error
          ? e.message
          : 'This square could not be read.',
    })
  }
}
