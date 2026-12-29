/// <reference lib="webworker" />
/** Works the ground's tiles out off the page's thread (`groundTiles.ts`). One that has left the view is given up. */
import { groundTile, type GroundAsk } from './groundTiles'

/** Without `ask`, the tile is not wanted any more. */
export interface ToGroundWorker {
  id: number
  ask?: GroundAsk
}
export type FromGroundWorker =
  | { floor: Uint16Array }
  | { id: number; tile: Awaited<ReturnType<typeof groundTile>> }
  | { id: number; error: string }

const scope = self as unknown as DedicatedWorkerGlobalScope
const say = (message: FromGroundWorker, transfer: Transferable[] = []) => scope.postMessage(message, transfer)

const under = new Map<number, AbortController>()
let floorSent = false
/** Goes before the first tile that needs it, so the page knows where the ground is gone as soon as it is. */
const sendFloor = (floor: Uint16Array) => {
  if (!floorSent) say({ floor })
  floorSent = true
}

scope.onmessage = async ({ data: { id, ask } }: MessageEvent<ToGroundWorker>) => {
  if (!ask) return under.get(id)?.abort()
  const controller = new AbortController()
  under.set(id, controller)
  try {
    const tile = await groundTile(ask, sendFloor, controller.signal)
    say({ id, tile }, [tile])
  } catch (error) {
    if (!controller.signal.aborted) say({ id, error: error instanceof Error ? error.message : String(error) })
  } finally {
    under.delete(id)
  }
}
