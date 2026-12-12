import type { FieldSheet } from './fieldSheets'
import type { Box, XY } from '@/lib/geoPdf/types'

type Corners = FieldSheet['corners']
export type Crop = { width: number; height: number; box: Box }
const quarters = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
] as const
/** The same normalized crops go to PDF.js, Core Graphics and PdfRenderer.
 * Render sequentially, retaining only JPEG bytes between calls. Each detail
 * tile uses the normal full-frame pixel budget on one quarter of the page. */
export async function drawSheet(
  sheet: Crop,
  tiled: boolean,
  render: (crop: Crop, index: number) => Promise<Uint8Array>,
) {
  const { box, width, height } = sheet
  if (!tiled) return { image: await render(sheet, 0) }
  const small = Math.max(0.25, 128 / Math.min(width, height))
  const image = await render({ box, width: Math.round(width * small), height: Math.round(height * small) }, 0)
  const [x, y, w, h] = box
  const quadrants: Uint8Array[] = []
  for (const [col, row] of quarters) {
    const tile: Crop = { width, height, box: [x + (col * w) / 2, y + (row * h) / 2, w / 2, h / 2] }
    quadrants.push(await render(tile, quadrants.length + 1))
  }
  return { image, quadrants }
}
/** Interpolate in Web Mercator, the same plane as the registered image.
 * Shared boundaries use identical coordinates even on rotated sheets. */
export function tileCorners(corners: Corners): Corners[] {
  const rad = Math.PI / 180
  const projected = corners.map(([x, y]) => [x, Math.asinh(Math.tan(y * rad))])
  function at(i: number, j: number): XY {
    if (i !== 1 && j !== 1) return corners[j === 0 ? i / 2 : 3 - i / 2]
    const u = i / 2,
      v = j / 2
    const interpolate = (k: number) =>
      (1 - v) * ((1 - u) * projected[0][k] + u * projected[1][k]) +
      v * ((1 - u) * projected[3][k] + u * projected[2][k])
    return [interpolate(0), Math.atan(Math.sinh(interpolate(1))) / rad]
  }
  return quarters.map(([x, y]) => [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)])
}
/** All registered images belong to one style. The overview stays under the
 * four opaque tiles during decode, zoom and pan, including a failed tile. */
export function sheetStyle(url: string, coordinates: Corners, detail?: string[]) {
  const sources: Record<string, { type: 'image'; url: string; coordinates: Corners }> = {
    sheet: { type: 'image', url, coordinates },
  }
  if (detail) {
    if (detail.length !== 4) throw Error('Expected four PDF map tiles.')
    tileCorners(coordinates).forEach((c, i) => {
      sources['sheet-' + i] = { type: 'image', url: detail[i], coordinates: c }
    })
  }
  return {
    version: 8 as const,
    sources,
    layers: [
      { id: 'paper', type: 'background' as const, paint: { 'background-color': '#ece8df' } },
      ...Object.keys(sources).map((source) => ({
        id: 'field-' + source,
        type: 'raster' as const,
        source,
        paint: { 'raster-fade-duration': 0 },
      })),
    ],
  }
}
