import { gunzipSync, strFromU8 } from 'fflate'
import { rasterDeps } from '@/components/raster-data/rasterDeps'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import { groundCellM, readSourceWindows } from '@/lib/rasterSources/read'
import { windowCellOf, windowCorners } from '@/lib/rasterSources/window'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { albersBoxToLngLat } from '../../dev-avast/projection'
import { examples, unpack } from '../../dev-lidar/inventory/property/grid'
import quesnel from '../../dev-lidar/inventory/property/inputs/quesnel.gz?url'
import thompson from '../../dev-lidar/inventory/property/inputs/thompson.gz?url'
import omineca from '../../dev-lidar/inventory/property/inputs/omineca.gz?url'
import { nativeGrid, screenCanopy, type Screen, type Grid } from './canopy'
import { studyWindow } from './window'

export type CanopyJob = Screen & { file?: File; flight: string }

async function read(job: CanopyJob): Promise<{ grid: Grid; source: string }> {
  const { file, gap, geometry } = job
  let box = studyWindow([{ name: '', id: '', geometry }], 4)
  if (gap) {
    const [a, b] = gap.coordinates.map(([x, y]) => lngLatToAlbers(x, y))
    box = [Math.min(a[0], b[0]) - 34, Math.min(a[1], b[1]) - 34, Math.max(a[0], b[0]) + 34, Math.max(a[1], b[1]) + 34]
  }
  const [w, s, e, n] = box
  if (!file) {
    const tile = examples.find((t) => t.x + 180 > w && t.x - 180 < e && t.y + 180 > s && t.y - 180 < n)
    if (!tile) throw Error('No bundled flight covers this location. Choose a local canopy-height GeoTIFF.')
    const response = await fetch({ quesnel, thompson, omineca }[tile.value])
    if (!response.ok) throw Error('Could not load the selected flight.')
    const bytes = new Uint8Array(await response.arrayBuffer())
    const grid = unpack(JSON.parse(strFromU8(bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes) : bytes)))
    return { grid, source: tile.label + ' · ' + grid.sources[0].split('/').at(-1) }
  }
  const x = 4 * Math.floor(w / 4),
    y = 4 * Math.ceil(n / 4)
  const width = 4 * Math.ceil((e - x) / 4),
    height = 4 * Math.ceil((y - s) / 4)
  if (width * height > 2000000) throw Error('The block window exceeds 2 km². Inspect a join or select a smaller shape.')
  const bounds = albersBoxToLngLat([x, y - height, x + width, y])
  const deps = rasterDeps(AbortSignal.timeout(90000))
  const tiff = await deps.openFile(file)
  const [raster] = await readSourceWindows(
    { ...rasterSource('meta-chm-v2')!, access: { kind: 'files' } },
    bounds,
    { maxCells: 8000000, targetCellM: 0, files: [file] },
    { ...deps, openFile: async () => tiff },
  )
  if (!raster) throw Error('The GeoTIFF misses this window.')
  if (raster.overview || raster.cell.some((d) => groundCellM(raster.epsg, Math.abs(d), bounds[1]) > 1.1))
    throw Error('Choose a canopy height model with native cells of 1 m or finer.')
  const source = file.name + ' · ' + (job.flight || 'Flight date unknown')
  if (raster.epsg === 3005 && raster.cell[0] === 1 && raster.cell[1] === -1) {
    const image = await tiff.getImage(0)
    const [ox, oy] = image.getOrigin()
    const offset = image.getGeoKeys()?.GTRasterTypeGeoKey === 2 ? 0.5 : 0
    return { grid: nativeGrid(raster, [ox - offset, oy + offset]), source }
  }
  const index = windowCellOf(raster)
  const canopy = new Float32Array(width * height).fill(NaN)
  for (let i = 0; i < canopy.length; i++) {
    const [u, v] = index(...albersToLngLat(x + (i % width) + 0.5, y - Math.floor(i / width) - 0.5))
    if (u < 0 || v < 0 || u >= raster.width || v >= raster.height) continue
    const value = raster.data[Math.floor(v) * raster.width + Math.floor(u)]
    if (Number.isFinite(value) && value !== raster.nodata) canopy[i] = value
  }
  const coverage = windowCorners(raster).map(([lon, lat]) => lngLatToAlbers(lon, lat))
  coverage.push(coverage[0])
  return { grid: { x, y, width, height, canopy, coverage }, source }
}

self.onmessage = async ({ data }: MessageEvent<CanopyJob>) => {
  try {
    const { grid, source } = await read(data)
    self.postMessage({ result: screenCanopy(data, grid), source })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Canopy analysis failed.' })
  }
}
