/**
 * UAV orthophotos as Web Mercator map tiles: `pgmaps-uav://{set}/{z}/{x}/{y}` names a set of images the
 * page registered (`uavTileProtocol.ts`) and a tile; each image under the tile is read at the coarsest
 * overview the tile can use and warped onto it, newest last so it lies on top. The window maths and the
 * warp are Sentinel-2's (`src/lib/sentinel2/tiles.ts`), given the image's own pixel size; the alpha band
 * of an OpenDroneMap orthophoto makes its no-data clear. DOM-free; the reader is passed in.
 */
import { tileReadWindow, tilePointLonLat, warpTile, SENTINEL_TILE_SIZE } from '@/lib/sentinel2/tiles'
import type { RasterReader } from '@/lib/sentinel2/window'
import type { StacBbox } from '@/lib/stac/search'
import type { UavImage } from './uavCatalogue'

export const UAV_TILE_PROTOCOL = 'pgmaps-uav'
export const UAV_TILE_SIZE = SENTINEL_TILE_SIZE
/** Below this zoom a flight is a few pixels wide: the map shows its outline instead. */
export const UAV_TILE_MIN_ZOOM = 12
/** A 5 cm orthophoto's own pixels are reached at zoom 21; past it MapLibre enlarges zoom 22's tiles. */
export const UAV_TILE_MAX_ZOOM = 22
/** Images read for one tile at most; flights rarely overlap, so more means the set is wrong. */
export const UAV_TILE_MAX_IMAGES = 6

export type UavTileImage = Pick<UavImage, 'href' | 'epsg' | 'pixelM' | 'bbox' | 'date'>

/** A tile's box in degrees. */
export function tileBounds(z: number, x: number, y: number): StacBbox {
  const [west, north] = tilePointLonLat(z, x, y, 0, 0)
  const [east, south] = tilePointLonLat(z, x, y, UAV_TILE_SIZE, UAV_TILE_SIZE)
  return [west, south, east, north]
}

/** The images under a tile, oldest first (so the newest is drawn last, on top), at most `UAV_TILE_MAX_IMAGES`. */
export function imagesForTile(images: readonly UavTileImage[], z: number, x: number, y: number): UavTileImage[] {
  const [west, south, east, north] = tileBounds(z, x, y)
  return images
    .filter((image) => image.bbox[0] < east && west < image.bbox[2] && image.bbox[1] < north && south < image.bbox[3])
    .sort((a, b) => a.date.localeCompare(b.date) || a.href.localeCompare(b.href))
    .slice(-UAV_TILE_MAX_IMAGES)
}

/** The tile template for a registered set. */
export const uavTileUrl = (set: string) => `${UAV_TILE_PROTOCOL}://${encodeURIComponent(set)}/{z}/{x}/{y}`

export function parseUavTileUrl(url: string): { set: string; z: number; x: number; y: number } | null {
  const match = /^pgmaps-uav:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(url)
  if (!match) return null
  const [z, x, y] = match.slice(2, 5).map(Number)
  return { set: decodeURIComponent(match[1]), z, x, y }
}

/**
 * A tile's pixels from the images given (already those under it), or null where none draws anything
 * or the zoom is outside the drawn range.
 */
export async function readUavTile(
  images: readonly UavTileImage[],
  z: number,
  x: number,
  y: number,
  reader: RasterReader,
  signal?: AbortSignal,
): Promise<Uint8ClampedArray | null> {
  if (z < UAV_TILE_MIN_ZOOM || z > UAV_TILE_MAX_ZOOM || !images.length) return null
  const out = new Uint8ClampedArray(UAV_TILE_SIZE * UAV_TILE_SIZE * 4)
  for (const image of images) {
    if (!/^https:\/\//.test(image.href)) continue
    const read = tileReadWindow(z, x, y, image.epsg, image.pixelM)
    const bands = await reader.read(image.href, { bbox: read.bbox, width: read.width, height: read.height, signal })
    if (bands.bands.length < 3) throw new Error('A UAV image has no colour bands.')
    warpTile(read, bands, z, x, y, out)
  }
  for (let i = 3; i < out.length; i += 4) if (out[i]) return out
  return null
}
