/** Works out skylines off the page's thread (`useSkyline`). */
import type { SkylineWorkerMessage, SkylineWorkerReply } from './client'
import { serveMapterhornSkylines } from './here'

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<SkylineWorkerMessage>) => void) | null
  postMessage(message: SkylineWorkerReply, transfer?: Transferable[]): void
}

const serve = serveMapterhornSkylines((message, transfer) => scope.postMessage(message, transfer))
scope.onmessage = (event) => serve(event.data)
