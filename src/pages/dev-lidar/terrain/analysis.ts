import { strToU8, zipSync } from 'fflate'
import type { GeoTIFFImage } from 'geotiff'
import { csvRows } from '@pgmaps/geo-toolkit/export/csv'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'
import { formatFor, type RasterFormatId } from '@/lib/geotiff/tiffFormats'
import { writeGeoTiff, type GeoTiffValues } from '@/lib/geotiff/writeGeoTiff'
import { loadTiffCodecs } from '@/lib/geotiffCodecs'
import { histogram } from '@/lib/histogram'
import {
  chooseOutlet,
  drainageBasin,
  drainageNetwork,
  OUTLET_SEARCH_M,
  streamSensitivity,
  STREAM_THRESHOLDS_HA,
  terrainDerivatives,
  TERRAIN_LAYERS,
  TERRAIN_NODATA,
  toolkitDirections,
  type TerrainLayer,
  type WhiteboxCommand,
  type WhiteboxTool,
} from '@/lib/lidar/whiteboxTerrain'
import { crsProjection } from '@/lib/rasterSources/window'
import { sha256Hex } from '@/lib/sha256'
import { catchmentPolygon, snapPourPoint, upstreamMask } from '@/lib/watershed/catchments'
import { downstreamCells, extractStreams, flowPathProfile, longestFlowPath } from '@/lib/watershed/flow'
import { cellCentre, type Coordinate, type SurfaceGrid, type ToLonLat } from '@/lib/watershed/surfaceGrid'
import { readTerrain } from './readTerrain'

export interface TerrainOptions {
  crop: boolean
  /** Null means derivatives only. */
  thresholdHa: number | null
  /** Null means suggest an interior outlet. A fixed coordinate is never moved to a stream. */
  outlet: Coordinate | null
  format: RasterFormatId
}

type Files = Record<string, Uint8Array>
const json = (v: unknown) => strToU8(JSON.stringify(v))
const seconds = (start: number) => (performance.now() - start) / 1000
const summarize = (id: TerrainLayer, values: GeoTiffValues) => ({
  id,
  values: values instanceof Float32Array ? values : Float32Array.from(values),
  histogram: histogram(values, { bins: 16 }),
})

/** Area still above each ground elevation in the selected basin. Keep the
 * histogram domain local to the mask so neighbouring peaks do not stretch it. */
export function basinHypsometry(grid: SurfaceGrid, mask: Uint8Array) {
  const { values, cellM } = grid
  let min = Infinity,
    max = -Infinity,
    peaks = 0
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    const z = values[i]
    if (!Number.isFinite(z)) throw Error('The watershed includes missing elevation.')
    if (z < min) min = z
    if (z > max) {
      max = z
      peaks = 1
    } else if (z === max) peaks++
  }
  if (!peaks) throw Error('The watershed is empty.')
  const row = (elevationM: number, cells: number) => ({ elevationM, cells, areaHa: (cells * cellM ** 2) / 10000 })
  if (max === min) return [row(max, peaks)]
  const { bins, binned } = histogram(values, { bins: 20, domain: [min, max], include: (i) => !!mask[i] })
  let remaining = binned
  const rows = bins.map((bin) => {
    const point = row(bin.from, remaining)
    remaining -= bin.count
    return point
  })
  rows.push(row(max, peaks))
  return rows
}

async function validateDrainage(
  grid: SurfaceGrid,
  epsg: number,
  outlet: number,
  threshold: number,
  counts: Float64Array,
  read: (id: WhiteboxTool) => Promise<GeoTiffValues>,
  files: Files,
) {
  const tests = streamSensitivity(grid, counts, await read('extract_streams'), threshold)
  const dirs = toolkitDirections(await read('d8_pointer'), grid.values)
  const mask = upstreamMask(grid, dirs, outlet)
  const watershed = await read('watershed_from_raster_pour_points')
  for (let i = 0; i < mask.length; i++)
    if ((watershed[i] === 1) !== (mask[i] === 1)) throw Error('Watershed cells disagree with the D8 paths.')
  const projection = crsProjection(epsg)
  const toLonLat: ToLonLat = (xy) => projection.inverse(xy)
  const basin = catchmentPolygon(grid, dirs, mask, outlet, toLonLat, { surface: 'existing', role: 'watershed' })
  if (basin.properties.cells !== counts[outlet]) throw Error('Watershed area disagrees with outlet accumulation.')
  const xy = cellCentre(grid, outlet)
  const nearby = snapPourPoint(grid, dirs, counts, xy, OUTLET_SEARCH_M)
  const next = downstreamCells(dirs, grid)
  const profile = flowPathProfile(grid, next, longestFlowPath(dirs, grid, next), grid.values, outlet)
  const cellArea = grid.cellM ** 2
  const hypsometry = basinHypsometry(grid, mask)
  const streams = extractStreams(
    counts.map((n) => n * cellArea),
    dirs,
    grid,
    toLonLat,
    {
      thresholdM2: threshold * cellArea,
      minLengthM: 0,
      next,
    },
  )
  files['streams.geojson'] = json(streams)
  files['watershed.geojson'] = json(basin)
  files['hypsometry.csv'] = strToU8(
    csvRows([
      ['ground_elevation_m', 'cells_at_or_above', 'area_at_or_above_ha'],
      ...hypsometry.map(({ elevationM, cells, areaHa }) => [elevationM, cells, areaHa]),
    ]),
  )
  files['profile.csv'] = strToU8(
    csvRows([
      ['upstream_distance_m', 'ground_elevation_m'],
      ...profile.distanceM.map((d, i) => [d, profile.elevationM[i]]),
    ]),
  )
  return {
    basin,
    profile,
    tests,
    streams,
    summary: {
      hypsometry,
      thresholdCells: threshold,
      ...basin.properties,
      outletProjected: xy,
      onStream: counts[outlet] >= threshold,
      nearby: { distanceM: nearby.distanceM, xy: cellCentre(grid, nearby.cell), cells: counts[nearby.cell] },
      reaches: streams.features.length,
      lengthM: streams.features.reduce((n, line) => n + line.properties.lengthM, 0),
      profileLengthM: profile.distanceM.at(-1),
      tests,
    },
  }
}

/** Run in a dedicated worker. WASM reads its own temporary GeoTIFFs, preserving the unmodified
 * ground independently of conditioning. Only the final GIS files use the chosen lossless codec. */
export async function analyzeTerrain(
  image: GeoTIFFImage,
  source: { name: string; bytes: number; whiteboxVersion: string },
  options: TerrainOptions,
  toolSource: string | Uint8Array<ArrayBuffer>,
  progress: (stage: string) => void,
) {
  const started = performance.now()
  const { thresholdHa, outlet } = options
  if (thresholdHa !== null && !STREAM_THRESHOLDS_HA.includes(thresholdHa))
    throw Error('Select a valid stream threshold.')
  const { grid, info } = await readTerrain(image, options.crop, outlet)
  const { width, height, west, north, epsg, cellM, verticalEpsg } = info
  const geo = { width, height, west, north, epsg, cellX: cellM, cellY: cellM }
  const format = formatFor('values', options.format)
  const codecs = await loadTiffCodecs(format)
  const files: Files = {}
  const working: Files = {
    'dem.tif': writeGeoTiff(
      {
        ...geo,
        values: grid.values.map((z) => (Number.isFinite(z) ? z : TERRAIN_NODATA)),
        nodata: TERRAIN_NODATA,
      },
      { codec: 'none' },
    ),
  }
  const demSha256 = await sha256Hex(working['dem.tif'])
  const tiff = await openGeoTiffModule()
  // D8 validation and GIS export need the same bands. Release each decoded band as soon as it is written.
  const decoded = new Map<WhiteboxTool, Float32Array | Float64Array>()
  const read = async (id: WhiteboxTool) => {
    const cached = decoded.get(id)
    if (cached) return cached
    const bytes = working[id + '.tif']
    const result = await (await tiff.fromArrayBuffer(bytes.slice().buffer)).getImage()
    if (result.getWidth() !== width || result.getHeight() !== height)
      throw Error('Unexpected Whitebox raster dimensions.')
    const missing = result.getGDALNoData()
    const [raw] = await result.readRasters({ samples: [0] })
    if (typeof raw === 'number') throw Error('Expected a single Whitebox band.')
    const values = raw instanceof Float64Array || raw instanceof Float32Array ? raw : Float32Array.from(raw)
    for (let i = 0; i < values.length; i++) if (values[i] === missing || !Number.isFinite(values[i])) values[i] = NaN
    decoded.set(id, values)
    return values
  }
  progress('Loading Whitebox')
  const init = performance.now()
  const { initTools, runTool } = await import('whitebox-wasm/tools')
  await initTools(toolSource)
  const compileSeconds = seconds(init)
  const steps: { id: WhiteboxTool; args: string[]; stdout: string[]; seconds: number }[] = []
  const run: WhiteboxCommand = async (id, inputs, flags = []) => {
    progress(TERRAIN_LAYERS[id][0])
    const name = id + '.tif'
    const args = Object.entries(inputs).map(([key, file]) => '--' + key + '=/work/' + file)
    args.push('--output=/work/' + name, ...flags)
    const input = Object.fromEntries(Object.values(inputs).map((file) => [file, working[file]]))
    const start = performance.now()
    const response = await runTool(id, { input, args })
    if (response.exitCode !== 0 || !response.files[name])
      throw Error(TERRAIN_LAYERS[id][0] + ' failed. ' + response.stdout.join(' '))
    working[name] = response.files[name]
    steps.push({ id, args, stdout: response.stdout, seconds: seconds(start) })
  }
  await terrainDerivatives(run)
  let drainage = null
  if (thresholdHa !== null) {
    const threshold = Math.ceil((thresholdHa * 10000) / cellM ** 2)
    await drainageNetwork(run, threshold)
    const counts = Float64Array.from(await read('d8_flow_accum'))
    const chosen = chooseOutlet(grid, counts, outlet)
    const pour = new Int32Array(width * height).fill(TERRAIN_NODATA)
    pour[chosen] = 1
    working['pour.tif'] = writeGeoTiff({ ...geo, values: pour, nodata: TERRAIN_NODATA }, { codec: 'none' })
    await drainageBasin(run)
    progress('Checking flow paths and watershed coverage')
    drainage = await validateDrainage(grid, epsg, chosen, threshold, counts, read, files)
    files['pour.tif'] = writeGeoTiff(
      { ...geo, values: pour, nodata: TERRAIN_NODATA, description: 'Outlet' },
      format,
      undefined,
      codecs,
    )
  }
  const analysisSeconds = seconds(started)
  const layers = []
  for (const id of ['dem' as const, ...steps.map((step) => step.id)]) {
    const [description, unit] = TERRAIN_LAYERS[id]
    progress('Writing ' + description.toLowerCase())
    const values = id === 'dem' ? grid.values : await read(id)
    if (id !== 'dem') decoded.delete(id)
    delete working[id + '.tif']
    layers.push(summarize(id, values))
    files[id + '.tif'] = writeGeoTiff(
      {
        ...geo,
        verticalEpsg: unit === 'm' ? verticalEpsg : undefined,
        values,
        nodata: NaN,
        description,
        unit: unit === '°' ? 'degree' : unit,
      },
      format,
      undefined,
      codecs,
    )
  }
  const log = {
    source,
    normalizedDemSha256: demSha256,
    options,
    grid: info,
    compileSeconds,
    steps,
    analysisSeconds,
    drainage: drainage?.summary,
    layers: layers.map(({ id, histogram }) => ({ id, histogram })),
    limitations:
      'Modelled drainage. Upstream support may end at the grid edge or gaps. Verify channels and culverts against mapping and field evidence.',
    beforeZipSeconds: seconds(started),
  }
  files['run.json'] = json(log)
  progress('Packaging GIS files')
  const archive = zipSync(files, { level: 0 })
  return { info, drainage, layers, archive, log, wallSeconds: seconds(started) }
}

export type TerrainResult = Awaited<ReturnType<typeof analyzeTerrain>>
