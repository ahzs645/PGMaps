import { decode } from 'fast-png'
import {
  DEM_TILE_SIZE,
  EARTH_RADIUS_METERS,
  ElevationGrid,
  MAX_DEM_ZOOM,
  MIN_DEM_ZOOM,
  decodeTerrariumElevation,
  demTileCoordinates,
  demTileUrl,
  lngLatToWorldPixel,
  type DemTileRange,
} from '@pgmaps/geo-toolkit/terrain/terrain'
import { CITY_CELL, CITY_N, CITY_SPAN, type CityLocation, type CityTerrain } from './types'

const METRES_PER_DEGREE = (Math.PI * EARTH_RADIUS_METERS) / 180
const TILE_LIMIT = 320 * 1024
const INVALID = 'The terrain provider returned an invalid elevation tile.'

async function readTile(url: string, signal: AbortSignal, requestTile: typeof fetch) {
  const response = await requestTile(url, { signal })
  if (!response.ok) throw new Error(`Terrain unavailable (HTTP ${response.status}).`)
  if (Number(response.headers.get('content-length')) > TILE_LIMIT) {
    await response.body?.cancel()
    throw new Error(INVALID)
  }
  const bytes = await response.arrayBuffer()
  const header = new DataView(bytes)
  if (
    bytes.byteLength < 26 ||
    bytes.byteLength > TILE_LIMIT ||
    header.getUint32(16) !== DEM_TILE_SIZE ||
    header.getUint32(20) !== DEM_TILE_SIZE
  )
    throw new Error(INVALID)

  // AWS supplies RGB Terrarium PNGs. Preserve raw bytes in browsers and Node,
  // avoiding canvas colour management and premultiplication.
  const png = decode(bytes, { checkCrc: true })
  if (png.depth !== 8 || png.palette || png.transparency || (png.channels !== 3 && png.channels !== 4))
    throw new Error(INVALID)
  const samples = new Float32Array(DEM_TILE_SIZE ** 2)
  for (let i = 0, j = 0; i < samples.length; i++, j += png.channels) {
    const value = decodeTerrariumElevation(png.data[j], png.data[j + 1], png.data[j + 2])
    const masked = png.channels === 4 && png.data[j + 3] !== 255
    samples[i] = masked || value === -32768 ? NaN : value
  }
  return samples
}

/** Mapzen Terrain Tiles on AWS, https://registry.opendata.aws/terrain-tiles/.
 * Resolution is delivered pixel spacing at the centre. The source DEMs in
 * the mosaic can be coarser (e.g. NRCan CDEM, approximately 20–400 m).
 * The 129×129 grid interpolates this surface to match the city's vector data. */
export async function cityTerrain(
  location: CityLocation,
  signal: AbortSignal,
  requestTile: typeof fetch = fetch,
): Promise<CityTerrain> {
  signal.throwIfAborted()
  const { lng, lat } = location
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lat) > 85.05112878 || Math.abs(lng) > 180)
    throw new Error('Choose a city within the Web Mercator map.')
  const metresPerLongitude = METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180)
  const half = CITY_SPAN / 2
  const longitude = (col: number) => lng + (col * CITY_CELL - half) / metresPerLongitude
  const latitude = (row: number) => lat + (half - row * CITY_CELL) / METRES_PER_DEGREE

  // Aim for 16–32 m delivered spacing across latitudes. A finer mesh would
  // primarily oversample the underlying CDEM/SRTM at most locations.
  const levelZeroSpacing = (360 * metresPerLongitude) / DEM_TILE_SIZE
  const zoom = Math.max(MIN_DEM_ZOOM, Math.min(MAX_DEM_ZOOM, Math.floor(Math.log2(levelZeroSpacing / 16))))
  const tiles = 2 ** zoom
  const [left, top] = lngLatToWorldPixel(longitude(0), latitude(0), zoom)
  const [right, bottom] = lngLatToWorldPixel(longitude(CITY_N), latitude(CITY_N), zoom)
  // ElevationGrid samples at pixel centres. Include the neighbouring texel
  // on both sides so interpolation is continuous across tile boundaries.
  const minX = Math.floor((left - 0.5) / DEM_TILE_SIZE)
  const minY = Math.floor((top - 0.5) / DEM_TILE_SIZE)
  const maxX = Math.floor((right + 0.5) / DEM_TILE_SIZE)
  const maxY = Math.floor((bottom + 0.5) / DEM_TILE_SIZE)
  const tileCount = (maxX - minX + 1) * (maxY - minY + 1)
  if (minY < 0 || maxY >= tiles || tileCount > 4)
    throw new Error('The full city square must fit within the terrain map.')
  const range: DemTileRange = { zoom, minX, minY, maxX, maxY, tileCount }
  const grid = new ElevationGrid(range)
  const request =
    typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : signal
  await Promise.all(
    demTileCoordinates(range).map(async ({ x, y }) => {
      // Keep the mosaic continuous across ±180° and wrap only the tile URL.
      const wrapped = ((x % tiles) + tiles) % tiles
      grid.setTile(x, y, await readTile(demTileUrl(wrapped, y, zoom), request, requestTile))
    }),
  )
  signal.throwIfAborted()

  const elevation = new Float32Array((CITY_N + 1) ** 2)
  for (let row = 0; row <= CITY_N; row++) {
    for (let col = 0; col <= CITY_N; col++) {
      const z = grid.elevationAt(longitude(col), latitude(row))
      if (!Number.isFinite(z)) throw new Error('The terrain source has missing elevation data here.')
      elevation[row * (CITY_N + 1) + col] = z
    }
  }
  return { elevation, credit: 'Mapzen Terrain · AWS Open Data', resolution: levelZeroSpacing / tiles }
}
