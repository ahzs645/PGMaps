/** The skyline runner with the browser's Mapterhorn reader: used by the worker, and by the page without one. */
import {
  createDemTileLoader,
  decodeDemImage,
  fetchDemTile,
} from '@pgmaps/geo-toolkit/map/layers/terrain-analysis-tiles'
import { serveSkylines, type SkylineWorkerReply } from './client'
import { createSkylineRunner, skylineBuffers } from './run'

/** Decoded tiles kept (1 MiB each), so a small move of the observer reads few new ones. */
const KEPT_TILES = 64
/** A skyline reads dozens of small tiles at once from one HTTP/2 host. */
const REQUESTS = 12

export function serveMapterhornSkylines(reply: (message: SkylineWorkerReply, transfer?: Transferable[]) => void) {
  const load = createDemTileLoader({
    fetchTile: fetchDemTile,
    decodeImage: decodeDemImage,
    cacheTiles: KEPT_TILES,
    maxRequests: REQUESTS,
  })
  return serveSkylines(createSkylineRunner(load), skylineBuffers, { postMessage: reply })
}
