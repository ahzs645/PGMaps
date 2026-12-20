/**
 * Counts a transition COG's cells at full resolution, one internal tile at a time (a whole
 * watershed group is 60–90 million cells, too many to hold at once), over the whole raster or only
 * the cells whose centres fall inside a polygon (a watershed group, a drawn area). The reader is
 * passed in: geotiff.js in the browser's worker, an in-memory grid in the tests. DOM and network free.
 */
import { polygonScanner, type GridPoint } from './grid'
import { addCount, type TransitionCounts } from './transition'

export interface CodeImage {
  width: number
  height: number
  tileWidth: number
  tileHeight: number
  /** The top-left corner, in the image's CRS. */
  origin: [number, number]
  /** Cell size in the CRS's units (square cells, north up). */
  pixel: number
  nodata: number | null
  /** The cells of a pixel window [left, top, right, bottom), row-major. */
  readWindow(window: [number, number, number, number], signal?: AbortSignal): Promise<ArrayLike<number>>
}

/** Polygons in the image's CRS: each a list of rings of [x, y]. */
export type CrsPolygons = [number, number][][][]

export interface TallyOptions {
  mask?: CrsPolygons | null
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

/** The transition counts of an image's cells, optionally only those inside `mask`. */
export async function tallyCodeImage(image: CodeImage, options: TallyOptions = {}): Promise<TransitionCounts> {
  const { mask, signal, onProgress } = options
  const { width, height, tileWidth, tileHeight, origin, pixel, nodata } = image
  const toPixel = ([x, y]: [number, number]): GridPoint => [(x - origin[0]) / pixel, (origin[1] - y) / pixel]
  const polygons = mask?.map((rings) => rings.map((ring) => ring.map(toPixel))) ?? null
  let left = 0,
    top = 0,
    right = width,
    bottom = height
  if (polygons) {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity
    for (const [x, y] of polygons.flat(2)) {
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
    }
    left = Math.max(0, Math.floor(minX))
    right = Math.min(width, Math.ceil(maxX))
    top = Math.max(0, Math.floor(minY))
    bottom = Math.min(height, Math.ceil(maxY))
  }
  const scanners = polygons?.map(polygonScanner) ?? null
  const counts: TransitionCounts = new Map()
  const tiles: [number, number][] = []
  for (let ty = Math.floor(top / tileHeight) * tileHeight; ty < bottom; ty += tileHeight)
    for (let tx = Math.floor(left / tileWidth) * tileWidth; tx < right; tx += tileWidth) tiles.push([tx, ty])
  let done = 0
  for (const [tx, ty] of tiles) {
    if (signal?.aborted) throw signal.reason ?? Error('Aborted')
    const w = Math.min(tileWidth, width - tx),
      h = Math.min(tileHeight, height - ty)
    let inside: Uint8Array | null = null
    if (scanners) {
      inside = new Uint8Array(w * h)
      let any = false
      for (const scanner of scanners)
        for (let r = Math.max(ty, scanner.firstRow); r <= Math.min(ty + h - 1, scanner.lastRow); r++)
          for (const [a, b] of scanner.spans(r))
            for (let c = Math.max(tx, a); c <= Math.min(tx + w - 1, b); c++) {
              inside[(r - ty) * w + (c - tx)] = 1
              any = true
            }
      if (!any) {
        onProgress?.(++done, tiles.length)
        continue
      }
    }
    const cells = await image.readWindow([tx, ty, tx + w, ty + h], signal)
    for (let i = 0; i < w * h; i++) {
      if (inside && !inside[i]) continue
      const v = cells[i]
      if (v === nodata || Number.isNaN(v)) continue
      addCount(counts, v)
    }
    onProgress?.(++done, tiles.length)
  }
  return counts
}
