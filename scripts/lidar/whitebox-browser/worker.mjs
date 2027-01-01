import { zipSync } from 'fflate'
import { initTools, listTools, runTool } from 'whitebox-wasm/tools'
import proj4 from 'proj4'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'
import { writeGeoTiff } from '@/lib/geotiff/writeGeoTiff'
import { projectionDefinition } from '@/lib/geo/projectedCrs'
import { routeSurface, extractStreams } from '@/lib/watershed/flow'
import { upstreamMask, catchmentPolygon, MAX_CATCHMENT_CELLS } from '@/lib/watershed/catchments'
import { cellCentre, cellIndexAt } from '@/lib/watershed/surfaceGrid'
import { terrainDerivatives, drainageNetwork, drainageBasin } from '@/lib/lidar/whiteboxTerrain'

const { performance, console, TextEncoder } = globalThis
const seconds = (t) => Math.round(performance.now() - t) / 1000
const geojson = (data) => new TextEncoder().encode(JSON.stringify(data))

async function calculate(xy) {
  const t = performance.now()
  const files = {},
    steps = []
  const tiff = await openGeoTiffModule()
  const load = async (data) => (await tiff.fromArrayBuffer(data.slice().buffer)).getImage()
  const dem = new Uint8Array(await (await globalThis.fetch('./dem.tif')).arrayBuffer())
  const source = await load(dem)
  const width = source.getWidth(),
    height = source.getHeight(),
    n = width * height
  const [west, north] = source.getOrigin(),
    [dx, dy] = source.getResolution()
  const epsg = source.getGeoKeys().ProjectedCSTypeGeoKey
  const projection = proj4(projectionDefinition(epsg))
  const toLonLat = (p) => projection.inverse(p)
  if (
    n > MAX_CATCHMENT_CELLS ||
    dx !== 1 ||
    dy !== -1 ||
    source.getSamplesPerPixel() !== 1 ||
    source.getFileDirectory().ModelTransformation ||
    source.getGeoKeys().GTRasterTypeGeoKey === 2
  )
    throw Error('Use a north-up, projected, single-band 1 m DEM up to 4194304 cells.')
  const read = async (image) => {
    const nodata = image.getGDALNoData()
    const [z] = await image.readRasters({ samples: [0] })
    return Float64Array.from(z, (v) => (v === nodata || !Number.isFinite(v) ? NaN : v))
  }
  const grid = { width, height, cellM: dx, origin: [west + 0.5, north - 0.5], values: await read(source) }
  const started = performance.now()
  const routed = routeSurface(grid)
  const pgSeconds = seconds(started)
  const { directions, accumulation, diagnostics } = routed
  // Fixed projected outlet, or largest accumulation at least 30 cells from the outside edge.
  let outlet = -1
  if (xy.length) outlet = cellIndexAt(grid, ...xy)
  else
    for (let y = 30; y < height - 30; y++)
      for (let x = 30; x < width - 30; x++) {
        const i = y * width + x
        if (accumulation[i] > (accumulation[outlet] ?? 0)) outlet = i
      }
  if (!(accumulation[outlet] > 0)) throw Error('Choose an outlet inside valid terrain.')
  const xyOut = cellCentre(grid, outlet)
  const pgMask = upstreamMask(grid, directions, outlet)
  const basin = catchmentPolygon(grid, directions, pgMask, outlet, toLonLat, { surface: 'existing' })
  if (basin.properties.cells !== accumulation[outlet])
    throw Error('PGMaps area disagrees with its upstream cell count.')
  files['pg-basin.geojson'] = geojson(basin)
  const streamTests = []
  for (const ha of [0.5, 1, 2, 5]) {
    const streams = extractStreams(accumulation, directions, grid, toLonLat, { thresholdM2: ha * 10000, minLengthM: 0 })
    const lengthM = streams.features.reduce((s, f) => s + f.properties.lengthM, 0)
    streamTests.push({ ha, reaches: streams.features.length, lengthM })
    if (ha === 1) files['pg-streams.geojson'] = geojson(streams)
  }
  const write = (values, nodata) =>
    writeGeoTiff({ width, height, west, north, cellX: dx, cellY: -dy, epsg, values, nodata }, { codec: 'deflate' })
  // PGMaps terrain exports use NaN. A numeric sentinel keeps the WASM derivative kernels
  // from propagating a missing neighbour across an entire stencil.
  const normalize = !Number.isFinite(source.getGDALNoData())
  if (normalize && grid.values.includes(-9999)) throw Error('DEM collides with the numeric NoData sentinel.')
  const inputDem = normalize
    ? write(
        grid.values.map((z) => (Number.isFinite(z) ? z : -9999)),
        -9999,
      )
    : dem
  const pour = new Int32Array(n).fill(-9999)
  pour[outlet] = 1
  files['pour.tif'] = write(pour, -9999)
  files['pg-accum.tif'] = write(Uint32Array.from(accumulation), 0)
  files['pg-fill-depth.tif'] = write(Float32Array.from(routed.depth), NaN)
  const init = performance.now()
  await initTools(await globalThis.fetch('./engine.wasm'))
  const tools = await listTools()
  const compileSeconds = seconds(init)
  async function run(id, inputs, options = []) {
    const name = id + '.tif'
    const args = Object.entries(inputs).map(([key, v]) => '--' + key + '=/work/' + v)
    args.push('--output=/work/' + name, ...options)
    const input = Object.fromEntries(Object.values(inputs).map((v) => [v, v === 'dem.tif' ? inputDem : files[v]]))
    const start = performance.now()
    const result = await runTool(id, { args, input })
    const elapsed = seconds(start)
    const { exitCode, stdout } = result
    if (exitCode !== 0 || !result.files[name]) throw Error(id + ': ' + stdout.join(' '))
    console.log(id + ' ' + elapsed + ' s')
    files[name] = result.files[name]
    steps.push({ id, args, exitCode, stdout, seconds: elapsed })
  }
  await terrainDerivatives(run)
  await drainageNetwork(run, 10000)
  await drainageBasin(run)
  const acc = await read(await load(files['d8_flow_accum.tif']))
  const wb = await read(await load(files['watershed_from_raster_pour_points.tif']))
  const streams = await read(await load(files['extract_streams.tif']))
  let wbCells = 0,
    shared = 0,
    edgeCells = 0,
    noDataContact = 0,
    streamCells = 0
  const adjacent = [-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1]
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(grid.values[i]) !== Number.isFinite(acc[i]))
      throw Error('Whitebox accumulation changed the DEM coverage.')
    const aboveThreshold = acc[i] >= 10000
    if ((streams[i] === 1) !== aboveThreshold) throw Error('Whitebox stream mask disagrees with the 1 ha threshold.')
    if (streams[i] === 1) streamCells++
    if (wb[i] === 1) {
      wbCells++
      shared += pgMask[i]
      if (i < width || i >= n - width || i % width === 0 || i % width === width - 1) edgeCells++
      else if (adjacent.some((delta) => !Number.isFinite(grid.values[i + delta]))) noDataContact++
    }
  }
  if (!wbCells || wbCells !== acc[outlet])
    throw Error('Whitebox watershed and accumulation disagree: ' + wbCells + ' versus ' + acc[outlet])
  const stats = {
    width,
    height,
    west,
    north,
    epsg,
    cellM: dx,
    normalizedNoData: normalize,
    outlet: xyOut,
    pgSeconds,
    diagnostics,
    basin: basin.properties,
    streamTests,
    compileSeconds,
    tools: tools.length,
    steps,
    wbCells,
    shared,
    streamCells,
    edgeCells,
    noDataContact,
    truncated: edgeCells > 0 || noDataContact > 0,
    wallSeconds: seconds(t),
  }
  return { files, stats }
}

globalThis.onmessage = async ({ data }) => {
  try {
    const { files, stats } = await calculate(data)
    const archive = zipSync(files, { level: 0 })
    globalThis.postMessage({ files: Object.keys(files), stats, archive }, [archive.buffer])
  } catch (error) {
    globalThis.postMessage({ error: error.stack ?? String(error) })
  }
}
