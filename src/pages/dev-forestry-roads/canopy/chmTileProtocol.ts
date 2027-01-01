/**
 * The canopy height map as MapLibre raster tiles: a `pgmaps-chm://{z}/{x}/{y}` protocol that reads
 * one block of one Source Cooperative COG per tile (`readChmTile`), colours it in the block sheet's
 * classes (or the colours a `?c=` query names, `canopyPaletteParam`) and hands MapLibre an
 * ImageBitmap, which it uses without decoding. The last tiles' heights stay in memory
 * (`CHM_TILE_VALUES_KEPT`), so a change of colours draws them again without reading them again.
 * `pgmaps-chm://eth/{z}/{x}/{y}` draws ETH's 2020 map the same way, from Esri's lon/lat tiles
 * (`ethMercatorTile`, `ethFiles.ts`). MapLibre requests tiles
 * as the map moves, keeps parents and children drawn while they load, aborts a tile that leaves the
 * view (the abort reaches the block read) and caches the rest. Browser only.
 *
 * A small store says how many tiles are being read and which failed, for the layer's card.
 */
import * as maplibregl from 'maplibre-gl'
import { CHM_TILE_SIZE, chmTileRgba, readChmTile } from '@/lib/forestry/canopy/chmTiles'
import {
  canopyClassesWith,
  canopyPaletteParam,
  CANOPY_SHEET_COLORS,
  parseCanopyPalette,
} from '@/lib/forestry/canopy/canopyColouring'
import { ethMercatorTile } from '@/lib/forestry/canopy/ethTiles'
import { chmTileDeps } from './chmFiles'
import { readEthTile } from './ethFiles'

export const CHM_TILE_PROTOCOL = 'pgmaps-chm'
export const CHM_TILE_URL = `${CHM_TILE_PROTOCOL}://{z}/{x}/{y}`
/** Tiles whose heights are kept for a change of colours: 256 KB each. */
export const CHM_TILE_VALUES_KEPT = 64

/** The tiled sources the protocol draws: Meta CHM v2 (the plain address) and ETH 2020. */
export type ChmTileSource = 'meta-chm-v2' | 'eth-2020'

/**
 * The tile URL of a source in these colours (low to high); Meta CHM v2 in the sheet's colours is the
 * plain URL.
 */
export function chmTileUrl(colors: readonly string[], source: ChmTileSource = 'meta-chm-v2') {
  const param = canopyPaletteParam(colors)
  const base = source === 'eth-2020' ? `${CHM_TILE_PROTOCOL}://eth/{z}/{x}/{y}` : CHM_TILE_URL
  return param === canopyPaletteParam(CANOPY_SHEET_COLORS) ? base : `${base}?c=${param}`
}

export interface ChmTileStatus {
  /** Tiles being read now. */
  reading: number
  /** Tiles whose read failed, by `z/x/y`, with the reason; a later read of the same tile clears it. */
  failed: ReadonlyMap<string, string>
}

let status: ChmTileStatus = { reading: 0, failed: new Map() }
const listeners = new Set<() => void>()
function update(next: Partial<ChmTileStatus>) {
  status = { ...status, ...next }
  for (const listener of listeners) listener()
}

export const chmTileStatus = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  get: () => status,
  /** Forgets failures, when the layer is taken off (its tiles are read again when it comes back). */
  reset() {
    if (status.failed.size) update({ failed: new Map() })
  },
}

const message = (error: unknown) =>
  error instanceof Error ? error.message : 'The canopy height map could not be read.'

const TILE_PATH = /^pgmaps-chm:\/\/(?:(eth)\/)?(\d+)\/(\d+)\/(\d+)(?:\?c=([0-9a-f-]+))?$/

/** Heights of the last tiles read, most recent last; `null` is a tile with no file. */
const kept = new Map<string, Uint8Array | null>()
function keep(key: string, values: Uint8Array | null) {
  kept.delete(key)
  kept.set(key, values)
  while (kept.size > CHM_TILE_VALUES_KEPT) kept.delete(kept.keys().next().value!)
}

async function loadTile(params: { url: string }, abort: AbortController): Promise<{ data: ImageBitmap | null }> {
  const match = TILE_PATH.exec(params.url)
  if (!match) throw Error(`Not a canopy tile: ${params.url}`)
  const eth = match[1] === 'eth'
  const [z, x, y] = match.slice(2, 5).map(Number)
  const colors = parseCanopyPalette(match[5])
  if (match[5] && !colors) throw Error(`Not a canopy palette: ${match[5]}`)
  const classes = colors ? canopyClassesWith(colors) : undefined
  const key = `${eth ? 'eth/' : ''}${z}/${x}/${y}`
  update({ reading: status.reading + 1 })
  try {
    let values = kept.get(key)
    if (values === undefined)
      values = eth
        ? await ethMercatorTile(z, x, y, readEthTile(abort.signal))
        : await readChmTile(z, x, y, chmTileDeps(abort.signal))
    keep(key, values)
    const start = performance.now()
    const rgba = values && chmTileRgba(values, classes)
    // Measured, so a trace or a test can see each tile's main-thread cost.
    performance.measure('pgmaps-chm-colour', { start, end: performance.now() })
    const bitmap = rgba
      ? await createImageBitmap(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, CHM_TILE_SIZE, CHM_TILE_SIZE))
      : null
    if (status.failed.has(key)) {
      const failed = new Map(status.failed)
      failed.delete(key)
      update({ failed })
    }
    // A tile with no canopy (or no file) is a tile that exists and is clear, never a missing one.
    return { data: bitmap }
  } catch (error) {
    if (!abort.signal.aborted) update({ failed: new Map(status.failed).set(key, message(error)) })
    throw error
  } finally {
    update({ reading: status.reading - 1 })
  }
}

let registered = false
/** Registers the protocol once per page; safe to call on every render. */
export function registerChmTiles() {
  if (registered) return
  registered = true
  maplibregl.addProtocol(CHM_TILE_PROTOCOL, loadTile as unknown as Parameters<typeof maplibregl.addProtocol>[1])
}
