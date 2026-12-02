/**
 * ETH Global Canopy Height 2020 tiles from Esri's Living Atlas, as the plan reads them: one LERC tile
 * fetched once and decoded once however many map tiles need it (`ETH_TILES_KEPT` kept decoded), a
 * tile the service does not have remembered as empty, and at most `ETH_MAX_REQUESTS` fetches at once.
 * Browser only; the maths is `src/lib/forestry/canopy/ethTiles.ts`.
 */
import { ethTileUrl, type EthTile, type EthTileReader } from '@/lib/forestry/canopy/ethTiles'

/** Decoded tiles kept: 64 KB of heights each, plus a mask. */
export const ETH_TILES_KEPT = 256
/** Tile fetches to Esri in flight at once; the rest wait their turn. */
export const ETH_MAX_REQUESTS = 8

const tiles = new Map<string, Promise<EthTile | null>>()
let running = 0
const waiting: (() => void)[] = []

function slot(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new DOMException('The canopy tile was cancelled.', 'AbortError'))
  if (running < ETH_MAX_REQUESTS) {
    running++
    return Promise.resolve()
  }
  return new Promise<void>((resolve, reject) => {
    const turn = () => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }
    const abort = () => {
      const index = waiting.indexOf(turn)
      if (index >= 0) waiting.splice(index, 1)
      reject(new DOMException('The canopy tile was cancelled.', 'AbortError'))
    }
    waiting.push(turn)
    signal?.addEventListener('abort', abort, { once: true })
  })
}
function release() {
  const next = waiting.shift()
  if (next) next()
  else running--
}

async function fetchTile(level: number, row: number, col: number): Promise<EthTile | null> {
  await slot()
  try {
    const response = await fetch(ethTileUrl(level, row, col), { credentials: 'omit' })
    // The service answers 404 (or an empty body) where it holds no tile: no canopy data there.
    if (response.status === 404) return null
    if (!response.ok) throw Error(`Esri answered ${response.status} for an ETH canopy tile.`)
    const bytes = await response.arrayBuffer()
    if (!bytes.byteLength) return null
    const { default: Lerc } = await import('lerc')
    const decoded = Lerc.decode(bytes)
    return { pixels: decoded.pixels[0], mask: decoded.mask ?? null }
  } finally {
    release()
  }
}

/**
 * Reads one ETH tile, shared by every map tile and save that asks for it. A failed read is let go,
 * so the next asks again. The abort of one caller never cancels a read another is waiting on.
 */
export function readEthTile(signal?: AbortSignal): EthTileReader {
  return (level, row, col) => {
    const key = `${level}/${row}/${col}`
    let tile = tiles.get(key)
    if (tile) {
      tiles.delete(key)
      tiles.set(key, tile)
    } else {
      tile = fetchTile(level, row, col)
      tile.catch(() => {
        if (tiles.get(key) === tile) tiles.delete(key)
      })
      tiles.set(key, tile)
      while (tiles.size > ETH_TILES_KEPT) tiles.delete(tiles.keys().next().value!)
    }
    if (!signal) return tile
    if (signal.aborted) return Promise.reject(new DOMException('The canopy tile was cancelled.', 'AbortError'))
    return new Promise((resolve, reject) => {
      const abort = () => reject(new DOMException('The canopy tile was cancelled.', 'AbortError'))
      signal.addEventListener('abort', abort, { once: true })
      tile.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
    })
  }
}
