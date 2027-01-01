/**
 * Reads UAV orthophoto map tiles off the page's thread: the byte-range reads of the S3 COGs, the
 * decoding and the warp (`readUavTile`). The page's protocol (`uavTileProtocol.ts`) posts a tile with
 * the images under it and an id, and may post an abort for that id; the answer is the tile's RGBA,
 * transferred, or null where nothing is drawn.
 */
import { createCogReader } from '@/lib/sentinel2/cogReader'
import { readUavTile, type UavTileImage } from './uavTiles'

export type UavTileRequest =
  | { type: 'tile'; id: number; images: UavTileImage[]; z: number; x: number; y: number }
  | { type: 'abort'; id: number }
export type UavTileAnswer = { id: number; rgba: Uint8ClampedArray | null } | { id: number; error: string }

/** Simultaneous COG reads: S3 answers quickly and a flight is one or two files. */
const READ_CONCURRENCY = 6

const reader = createCogReader({ concurrency: READ_CONCURRENCY, what: 'A UAV image', host: 'its S3 bucket' })
const running = new Map<number, AbortController>()
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<UavTileRequest>) => void) | null
  postMessage(message: UavTileAnswer, transfer?: Transferable[]): void
}

scope.onmessage = async ({ data }) => {
  if (data.type === 'abort') {
    running.get(data.id)?.abort()
    return
  }
  const controller = new AbortController()
  running.set(data.id, controller)
  try {
    const rgba = await readUavTile(data.images, data.z, data.x, data.y, reader, controller.signal)
    if (!controller.signal.aborted) scope.postMessage({ id: data.id, rgba }, rgba ? [rgba.buffer] : [])
  } catch (error) {
    if (!controller.signal.aborted)
      scope.postMessage({ id: data.id, error: error instanceof Error ? error.message : 'The tile could not be read.' })
  } finally {
    running.delete(data.id)
  }
}
