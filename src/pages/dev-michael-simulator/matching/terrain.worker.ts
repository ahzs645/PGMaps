/// <reference lib="webworker" />
import { createTerrainHost, type TerrainRequest, type TerrainResponse } from './terrain'

const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<TerrainRequest>) => void
  postMessage: (message: TerrainResponse, transfer?: Transferable[]) => void
}
const handle = createTerrainHost()
scope.onmessage = async ({ data }) => {
  const reply = await handle(data)
  if (!reply) return
  const image = reply.kind === 'view' ? reply.model : reply.kind === 'error' ? undefined : reply.candidate
  scope.postMessage(reply, image ? [image.data.buffer] : [])
}
