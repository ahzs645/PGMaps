/** The worker's side: it keeps the file it opened and reads one node at a time for the page. */
import type { Cloud } from '../../cloud'
import type { DetailNode } from './source'

/** An opened file's remaining returns, where the file is. */
export interface DetailReader {
  nodes: DetailNode[]
  count: number
  read(node: number, signal: AbortSignal): Cloud | Promise<Cloud>
}
export interface Opened {
  cloud: Cloud
  detail?: DetailReader
}
export type DetailOutline = Pick<DetailReader, 'nodes' | 'count'>
/** The answer to opening a file. Without an outline the worker has nothing more to give. */
export type OpenReply = { cloud: Cloud; detail?: DetailOutline } | { error: string }
export type DetailRequest = { request: number; node: number } | { request: number; abort: true }
export type DetailReply = { request: number; cloud: Cloud } | { request: number; error: string }

export function cloudBuffers(cloud: Cloud) {
  const buffers = new Set<ArrayBuffer>()
  for (const part of [cloud, ...cloud.models, ...(cloud.extras ?? [])])
    for (const value of Object.values(part))
      if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) buffers.add(value.buffer)
  return [...buffers]
}

interface Scope {
  onmessage: ((event: MessageEvent) => unknown) | null
  postMessage(message: unknown, options?: { transfer: Transferable[] }): void
}

/** Open the file named by the first message, then answer for its nodes until the page ends the worker. */
export function serveDetail<Request>(scope: Scope, open: (request: Request) => Promise<Opened>, failure: string) {
  const running = new Map<number, AbortController>()
  let reader: DetailReader | undefined
  scope.onmessage = async ({ data }: MessageEvent<Request | DetailRequest>) => {
    if (typeof data === 'object' && data !== null && 'request' in data) {
      const { request } = data
      if ('abort' in data) {
        running.get(request)?.abort()
        return
      }
      const stop = new AbortController()
      running.set(request, stop)
      try {
        if (!reader?.nodes[data.node]) throw Error('This file has no such part.')
        const cloud = await reader.read(data.node, stop.signal)
        stop.signal.throwIfAborted()
        scope.postMessage({ request, cloud } satisfies DetailReply, { transfer: cloudBuffers(cloud) })
      } catch (error) {
        // Nobody waits for the answer to a request that was taken back.
        if (!stop.signal.aborted)
          scope.postMessage({
            request,
            error: error instanceof Error ? error.message : 'These returns could not be read.',
          } satisfies DetailReply)
      } finally {
        running.delete(request)
      }
      return
    }
    try {
      const { cloud, detail } = await open(data)
      reader = detail?.nodes.length ? detail : undefined
      scope.postMessage({ cloud, detail: reader && { nodes: reader.nodes, count: reader.count } } satisfies OpenReply, {
        transfer: cloudBuffers(cloud),
      })
    } catch (error) {
      scope.postMessage({ error: error instanceof Error ? error.message : failure } satisfies OpenReply)
    }
  }
}
