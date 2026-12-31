import type { GeoTIFF } from 'geotiff'
import { checkProjectMap, type PaperMap } from '@/lib/fieldNotes/projectMaps'
import { readTiffGrid } from './readTiffGrid'

// Low green valleys, tan uplands and pale ridges. Grey marks absent coverage.
const ramp = [
  [35, 94, 96],
  [93, 149, 113],
  [189, 194, 131],
  [190, 151, 107],
  [234, 222, 194],
  [250, 250, 247],
]
export async function renderProjectTiff(
  file: GeoTIFF,
  name: string,
  signal: AbortSignal,
  progress?: (percent: number) => void,
): Promise<PaperMap> {
  const { width, height, epsg, pixels, cells, geometry, grid } = await readTiffGrid(file, signal, progress)
  signal.throwIfAborted()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('Could not render this GeoTIFF.')
  const image = ctx.createImageData(width, height),
    out = image.data
  const relief = grid
    ? Math.max(0.01, grid.dx * (epsg === 4326 ? 111320 * Math.cos((grid.north * Math.PI) / 180) : 1))
    : 1
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = geometry.index(x, y),
        j = 4 * (y * width + x)
      out[j + 3] = 255
      if (i >= 0 && cells && grid && Number.isFinite(cells[i])) {
        const z = cells[i]
        const t = grid.max > grid.min ? ((z - grid.min) / (grid.max - grid.min)) * 5 : 2.5
        const a = Math.min(4, Math.floor(t)),
          f = t - a
        const left = i % width ? cells[i - 1] : z,
          up = i >= width ? cells[i - width] : z
        const diff = 2 * z - (Number.isFinite(left) ? left : z) - (Number.isFinite(up) ? up : z)
        const shade = 1 + 0.36 * Math.tanh(diff / relief)
        for (let k = 0; k < 3; k++) out[j + k] = shade * ((1 - f) * ramp[a][k] + f * ramp[a + 1][k])
      } else {
        const alpha = pixels && i >= 0 ? pixels[i * 4 + 3] / 255 : 0
        for (let k = 0; k < 3; k++) out[j + k] = alpha && pixels ? pixels[i * 4 + k] * alpha + 205 * (1 - alpha) : 205
      }
    }
  ctx.putImageData(image, 0, 0)
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(Error('Could not prepare this map.'))), 'image/jpeg', 0.95),
  )
  canvas.width = canvas.height = 1
  signal.throwIfAborted()
  const map: PaperMap = {
    kind: 'geotiff',
    name: name.slice(0, 180),
    registration: { page: 1, crs: 'EPSG:' + epsg, errorM: geometry.errorM, corners: geometry.corners },
    image: new Uint8Array(await blob.arrayBuffer()),
    ...(grid && cells ? { elevation: { grid, bytes: new Uint8Array(cells.buffer) } } : {}),
  }
  checkProjectMap(map)
  return map
}
