/**
 * Reads stac-floodplains-bc's COGs off the page's thread: map tiles in a look (`tiles.ts`) and full
 * resolution transition counts over a group or a polygon (`cogSummary.ts`). Byte-range reads through
 * geotiff.js; the page's side is `floodplainClient.ts`. A message may be aborted by its id.
 */
import { fromUrl, type GeoTIFF } from 'geotiff'
import proj4 from 'proj4'
import { clipRequest } from '@/lib/sentinel2/window'
import { tallyCodeImage, type CrsPolygons } from './cogSummary'
import { FLOODPLAIN_ASSET_PREFIX } from './stac'
import {
  FLOODPLAIN_TILE_MAX_ZOOM,
  FLOODPLAIN_TILE_MIN_ZOOM,
  tileReadWindow,
  warpCodes,
  type FloodplainTileRequest,
} from './tiles'

export type FloodplainWorkerRequest =
  | ({ type: 'tile'; id: number } & FloodplainTileRequest)
  | { type: 'tally'; id: number; cogHref: string; epsg: number; mask: [number, number][][][] | null }
  | { type: 'abort'; id: number }

export type FloodplainWorkerAnswer =
  | { id: number; rgba: Uint8ClampedArray | null }
  | { id: number; counts: [number, number][] }
  | { id: number; progress: [number, number] }
  | { id: number; error: string }

const files = new Map<string, Promise<GeoTIFF>>()
const MAX_FILES = 8
function open(href: string): Promise<GeoTIFF> {
  if (!href.startsWith(FLOODPLAIN_ASSET_PREFIX)) return Promise.reject(Error('Not a stac-floodplains-bc asset.'))
  let file = files.get(href)
  if (!file) {
    file = fromUrl(href, { allowFullFile: false, credentials: 'omit', blockSize: 65536, cacheSize: 128 })
    file.catch(() => files.delete(href))
    files.set(href, file)
    while (files.size > MAX_FILES) files.delete(files.keys().next().value!)
  }
  return file
}

async function readTile(request: FloodplainTileRequest, signal: AbortSignal): Promise<Uint8ClampedArray | null> {
  const { epsg, z, x, y, look, cogHref } = request
  if (z < FLOODPLAIN_TILE_MIN_ZOOM || z > FLOODPLAIN_TILE_MAX_ZOOM) return null
  const tiff = await open(cogHref)
  const image = await tiff.getImage()
  const nodata = image.getGDALNoData()
  const read = tileReadWindow(z, x, y, epsg)
  const clip = clipRequest(read, image.getBoundingBox() as [number, number, number, number])
  if (!clip) return null
  const [part] = (await tiff.readRasters({
    bbox: clip.bbox,
    width: clip.width,
    height: clip.height,
    resampleMethod: 'nearest',
    signal,
  })) as unknown as [ArrayLike<number>]
  const cells = new Float64Array(read.width * read.height).fill(nodata ?? NaN)
  for (let r = 0; r < clip.height; r++) {
    const target = (clip.row + r) * read.width + clip.column
    for (let c = 0; c < clip.width; c++) cells[target + c] = part[r * clip.width + c]
  }
  return warpCodes(read, cells, nodata, look, z, x, y)
}

async function tally(
  cogHref: string,
  epsg: number,
  lonLat: [number, number][][][] | null,
  id: number,
  signal: AbortSignal,
) {
  const tiff = await open(cogHref)
  const image = await tiff.getImage(0)
  const [x0, y0] = image.getOrigin()
  const toUtm = proj4('EPSG:4326', `+proj=utm +zone=${epsg - 32600} +datum=WGS84 +units=m +no_defs`)
  const mask: CrsPolygons | null =
    lonLat?.map((rings) => rings.map((ring) => ring.map((p) => toUtm.forward(p) as [number, number]))) ?? null
  let last = 0
  const counts = await tallyCodeImage(
    {
      width: image.getWidth(),
      height: image.getHeight(),
      tileWidth: image.getTileWidth(),
      tileHeight: image.getTileHeight(),
      origin: [x0, y0],
      pixel: image.getResolution()[0],
      nodata: image.getGDALNoData(),
      readWindow: async (window, s) =>
        ((await image.readRasters({ window, signal: s })) as unknown as ArrayLike<number>[])[0],
    },
    {
      mask,
      signal,
      onProgress: (done, total) => {
        const now = Date.now()
        if (now - last < 150 && done < total) return
        last = now
        scope.postMessage({ id, progress: [done, total] })
      },
    },
  )
  return [...counts]
}

const running = new Map<number, AbortController>()
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<FloodplainWorkerRequest>) => void) | null
  postMessage(message: FloodplainWorkerAnswer, transfer?: Transferable[]): void
}

scope.onmessage = async ({ data }) => {
  if (data.type === 'abort') {
    running.get(data.id)?.abort()
    return
  }
  const controller = new AbortController()
  running.set(data.id, controller)
  try {
    if (data.type === 'tile') {
      const rgba = await readTile(data, controller.signal)
      if (!controller.signal.aborted) scope.postMessage({ id: data.id, rgba }, rgba ? [rgba.buffer] : [])
    } else {
      const counts = await tally(data.cogHref, data.epsg, data.mask, data.id, controller.signal)
      if (!controller.signal.aborted) scope.postMessage({ id: data.id, counts })
    }
  } catch (error) {
    if (!controller.signal.aborted)
      scope.postMessage({
        id: data.id,
        error: error instanceof Error ? error.message : 'The floodplain COG could not be read.',
      })
  } finally {
    running.delete(data.id)
  }
}
