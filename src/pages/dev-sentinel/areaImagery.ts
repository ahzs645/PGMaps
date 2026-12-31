import { GeoTIFF } from 'geotiff'
import proj4 from 'proj4'
import type { MapQuadCoordinates } from '@pgmaps/geo-toolkit/map/map-layers'

type Point = [number, number]
export type AreaGrid = {
  epsg: number
  west: number
  north: number
  width: number
  height: number
  resolution: 20
  mask: Uint8Array
  total: number
  center: Point
  corners: MapQuadCoordinates
}
export type AreaSample = {
  year: number
  date: string
  id: string
  ndvi: Float32Array
  nbr: Float32Array
  clear: number
  total: number
  coverage: number
}

// Scan the centre of each row, with half-open edges so a vertex shared by
// two segments is not counted twice. Even-odd fill handles interior rings.
function paint(mask: Uint8Array, width: number, height: number, rings: Point[][]) {
  for (let row = 0; row < height; row++) {
    const y = row + 0.5
    const cuts: number[] = []
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i++) {
        const [x0, y0] = ring[i - 1],
          [x1, y1] = ring[i]
        if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) cuts.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0))
      }
    }
    cuts.sort((a, b) => a - b)
    for (let i = 1; i < cuts.length; i += 2) {
      const start = row * width + Math.ceil(cuts[i - 1] - 0.5)
      const end = row * width + Math.ceil(cuts[i] - 0.5)
      mask.fill(1, start, end)
    }
  }
}

/** Snap once, in metres. All years must match this exact native Sentinel-2 grid. */
export function prepareArea(polygon: GeoJSON.Polygon | GeoJSON.MultiPolygon): AreaGrid {
  const parts = polygon.type === 'Polygon' ? [polygon.coordinates] : polygon.coordinates
  let left = 180,
    right = -180,
    bottom = 90,
    top = -90
  for (const rings of parts)
    for (const ring of rings) {
      if (ring.length < 4 || ring[0][0] !== ring.at(-1)?.[0] || ring[0][1] !== ring.at(-1)?.[1])
        throw Error('Close each polygon ring.')
      for (const [lng, lat] of ring) {
        if (!(Math.abs(lng) <= 180 && lat >= -80 && lat <= 84)) throw Error('Select an area within UTM coverage.')
        left = Math.min(left, lng)
        right = Math.max(right, lng)
        bottom = Math.min(bottom, lat)
        top = Math.max(top, lat)
      }
    }
  if (!(left < right && bottom < top) || right - left > 1 || top - bottom > 1)
    throw Error('Select a polygon up to 5 km across.')
  const center: Point = [(left + right) / 2, (bottom + top) / 2]
  const zone = Math.min(60, Math.floor((center[0] + 180) / 6) + 1)
  const south = center[1] < 0
  const epsg = (south ? 32700 : 32600) + zone
  const utm = proj4('EPSG:4326', `+proj=utm +zone=${zone} ${south ? '+south' : ''} +datum=WGS84 +units=m +no_defs`)
  let west = Infinity,
    north = -Infinity,
    east = -Infinity,
    southEdge = Infinity
  const projected = parts.map((rings) =>
    rings.map((ring) =>
      ring.map(([lng, lat]) => {
        const [x, y] = utm.forward([lng, lat])
        west = Math.min(west, Math.floor(x / 20) * 20)
        north = Math.max(north, Math.ceil(y / 20) * 20)
        east = Math.max(east, Math.ceil(x / 20) * 20)
        southEdge = Math.min(southEdge, Math.floor(y / 20) * 20)
        return [x, y] as Point
      }),
    ),
  )
  const width = (east - west) / 20,
    height = (north - southEdge) / 20
  if (!(width > 0 && height > 0 && width <= 250 && height <= 250))
    throw Error('Select a polygon up to 5 km across on the 20 m grid.')
  const mask = new Uint8Array(width * height)
  for (const rings of projected)
    paint(
      mask,
      width,
      height,
      rings.map((ring) => ring.map(([x, y]) => [(x - west) / 20, (north - y) / 20])),
    )
  const total = mask.reduce((a, b) => a + b, 0)
  if (!total) throw Error('The polygon contains no 20 m cell centres.')
  const corners: MapQuadCoordinates = [
    utm.inverse([west, north]),
    utm.inverse([east, north]),
    utm.inverse([east, southEdge]),
    utm.inverse([west, southEdge]),
  ]
  return { epsg, west, north, width, height, resolution: 20, mask, total, center, corners }
}

const earth = 'https://earth-search.aws.element84.com/v1'
const pc = 'https://planetarycomputer.microsoft.com/api'
const collection = 'sentinel-2-l2a'
const sources = { earth: ['scl', 'red', 'nir', 'swir22'], pc: ['SCL', 'B04', 'B08', 'B12'] } as const
type Provider = keyof typeof sources
type Asset = {
  href: string
  'proj:transform': number[]
  'proj:shape': number[]
  'raster:bands'?: { scale?: number; offset?: number }[]
}
type Item = {
  id: string
  properties: {
    datetime: string
    'eo:cloud_cover': number
    'proj:epsg'?: number
    'proj:code'?: string
    'earthsearch:boa_offset_applied'?: boolean
    's2:processing_baseline'?: string
  }
  assets: Record<string, Asset>
}
type Get = (url: string, range?: { offset: number; length: number }) => Promise<Response>
class Unreachable extends Error {}

function containsGrid(asset: Asset, grid: AreaGrid) {
  if (!Array.isArray(asset['proj:transform']) || !Array.isArray(asset['proj:shape'])) return false
  const [dx, , x, , , y] = asset['proj:transform']
  const [rows, cols] = asset['proj:shape']
  return (
    grid.west >= x &&
    grid.north <= y &&
    grid.west + 20 * grid.width <= x + dx * cols &&
    grid.north - 20 * grid.height >= y - dx * rows
  )
}

async function summerScene(grid: AreaGrid, year: number, provider: Provider, get: Get) {
  const api = provider === 'pc' ? pc + '/stac/v1' : earth
  const bands = sources[provider]
  const [lon, lat] = grid.center
  const params = new URLSearchParams({
    collections: collection,
    bbox: [Math.max(-180, lon - 0.00001), lat - 0.00001, Math.min(180, lon + 0.00001), lat + 0.00001].join(','),
    datetime: `${year}-06-01T00:00:00Z/${year}-08-31T23:59:59Z`,
    limit: '250',
    fields: [
      'id',
      'properties.datetime',
      'properties.eo:cloud_cover',
      'properties.proj:epsg',
      'properties.proj:code',
      provider === 'pc' ? 'properties.s2:processing_baseline' : 'properties.earthsearch:boa_offset_applied',
      ...bands.map((b) => 'assets.' + b),
      '-geometry',
      '-links',
    ].join(','),
  })
  const result: {
    features: Item[]
    links?: { rel: string }[]
    numberMatched?: number
    context?: { matched?: number }
  } = await (await get(api + '/search?' + params)).json()
  // Earth Search can include a next link even when it returned every match.
  const matched = result.numberMatched ?? result.context?.matched
  if (
    !Array.isArray(result.features) ||
    (typeof matched === 'number' ? matched > result.features.length : result.links?.some((l) => l.rel === 'next'))
  )
    throw Error('Incomplete Sentinel-2 catalogue results.')
  const scenes = result.features.filter(
    ({ properties: p, assets, id }) =>
      id &&
      (p['proj:epsg'] === grid.epsg || p['proj:code'] === 'EPSG:' + grid.epsg) &&
      p.datetime.startsWith(year + '-') &&
      ['06', '07', '08'].includes(p.datetime.slice(5, 7)) &&
      Number.isFinite(p['eo:cloud_cover']) &&
      bands.every((b) => assets[b] && containsGrid(assets[b], grid)),
  )
  scenes.sort((a, b) => a.properties['eo:cloud_cover'] - b.properties['eo:cloud_cover'] || a.id.localeCompare(b.id))
  if (!scenes.length) throw Error(`No single Sentinel-2 tile covers this grid in summer ${year}.`)
  return scenes[0]
}

// Request one COG header, then just the compressed blocks intersecting the
// polygon window. Reject whole-file responses before reading the body.
async function windowBand(asset: Asset, token: string, grid: AreaGrid, scale: 10 | 20, get: Get, signal: AbortSignal) {
  const url = new URL(asset.href)
  const hostOK = token
    ? /^sentinel2l2a\d+\.blob\.core\.windows\.net$/.test(url.hostname)
    : url.hostname === 'sentinel-cogs.s3.us-west-2.amazonaws.com'
  if (!hostOK || url.protocol !== 'https:') throw Error('Unexpected Sentinel-2 asset host.')
  if (token) url.search = token
  const read = async (offset: number, length: number) => {
    const response = await get(url.href, { offset, length })
    const interval = response.headers.get('content-range')
    if (interval && !interval.startsWith(`bytes ${offset}-${offset + length - 1}/`))
      throw Error('Unexpected Sentinel-2 tile range.')
    const data = await response.arrayBuffer()
    if (data.byteLength !== length) throw Error('Incomplete Sentinel-2 tile range.')
    return data
  }
  const head = await read(0, 16384)
  const tiff = await GeoTIFF.fromSource({
    fetch: (ranges: { offset: number; length: number }[]) =>
      Promise.all(
        ranges.map(({ offset, length }) =>
          offset + length <= head.byteLength ? head.slice(offset, offset + length) : read(offset, length),
        ),
      ),
  })
  const image = await tiff.getImage()
  const [x, y] = image.getOrigin(),
    [dx, dy] = image.getResolution()
  const col = (grid.west - x) / scale,
    row = (y - grid.north) / scale
  const right = col + grid.width * (20 / scale),
    bottom = row + grid.height * (20 / scale)
  if (
    !image.isTiled ||
    image.getGeoKeys().ProjectedCSTypeGeoKey !== grid.epsg ||
    dx !== scale ||
    dy !== -scale ||
    !Number.isInteger(col) ||
    !Number.isInteger(row) ||
    col < 0 ||
    row < 0 ||
    right > image.getWidth() ||
    bottom > image.getHeight() ||
    image.getTileWidth() > 2048 ||
    image.getTileHeight() > 2048
  )
    throw Error('Sentinel-2 imagery does not align with this grid.')
  const across = Math.ceil(right / image.getTileWidth()) - Math.floor(col / image.getTileWidth())
  const down = Math.ceil(bottom / image.getTileHeight()) - Math.floor(row / image.getTileHeight())
  if (!(across * down <= 4)) throw Error('This area needs too many image blocks. Select a smaller area.')
  const data = await image.readRasters({ samples: [0], window: [col, row, right, bottom], interleave: true, signal })
  return data as ArrayLike<number>
}

function offsetFor(scene: Item, asset: Asset, provider: Provider) {
  if (provider === 'pc') {
    const baseline = Number(scene.properties['s2:processing_baseline'])
    if (!(baseline > 0)) throw Error('Missing Sentinel-2 processing baseline.')
    return baseline >= 4 ? -1000 : 0
  }
  const meta = asset['raster:bands']?.[0]
  if (meta?.scale !== 0.0001) throw Error('Unknown Sentinel-2 reflectance scale.')
  // Earth Search often advertises -0.1 even after correcting its COGs.
  return scene.properties['earthsearch:boa_offset_applied'] === true ? 0 : (meta.offset ?? 0) / meta.scale
}

async function sampleArea(
  grid: AreaGrid,
  year: number,
  provider: Provider,
  get: Get,
  signal: AbortSignal,
): Promise<AreaSample> {
  const scene = await summerScene(grid, year, provider, get)
  const [scl, red, nir, swir] = sources[provider].map((name) => scene.assets[name])
  let token = ''
  if (provider === 'pc') {
    token = (await (await get(pc + '/sas/v1/token/' + collection)).json()).token
    if (!token) throw Error('Could not authorize public Sentinel-2 tiles.')
  }
  const { width, mask, total } = grid
  const ndvi = new Float32Array(mask.length).fill(NaN)
  const nbr = new Float32Array(mask.length).fill(NaN)
  const classes = await windowBand(scl, token, grid, 20, get, signal)
  const valid = (i: number) => mask[i] && (classes[i] === 4 || classes[i] === 5)
  let clear = 0
  if (mask.some((_, i) => valid(i))) {
    const r = await windowBand(red, token, grid, 10, get, signal)
    const n = await windowBand(nir, token, grid, 10, get, signal)
    const s = await windowBand(swir, token, grid, 20, get, signal)
    const [dr, dn, ds] = [red, nir, swir].map((band) => offsetFor(scene, band, provider))
    // Require all four 10 m source pixels, then average reflectance *before* computing the ratio.
    const mean = (band: ArrayLike<number>, j: number, offset: number) => {
      const a = band[j],
        b = band[j + 1],
        c = band[j + 2 * width],
        d = band[j + 2 * width + 1]
      return Math.min(a, b, c, d) + offset > 0 ? (a + b + c + d) / 4 + offset : NaN
    }
    for (let i = 0; i < mask.length; i++) {
      if (!valid(i)) continue
      const j = Math.floor(i / width) * 4 * width + (i % width) * 2
      const a = mean(r, j, dr),
        b = mean(n, j, dn),
        c = s[i] + ds
      if (!(Math.min(a, b, c) > 0)) continue
      ndvi[i] = (b - a) / (b + a)
      nbr[i] = (b - c) / (b + c)
      clear++
    }
  }
  signal.throwIfAborted()
  return {
    year,
    date: scene.properties.datetime.slice(0, 10),
    id: scene.id,
    ndvi,
    nbr,
    clear,
    total,
    coverage: clear / total,
  }
}

/** One June–August scene. The fallback shares the same request and byte caps. */
export async function loadAreaYear(grid: AreaGrid, year: number, signal: AbortSignal): Promise<AreaSample> {
  if (!Number.isInteger(year) || year < 2015 || year > new Date().getUTCFullYear())
    throw Error('Invalid Sentinel-2 year.')
  let calls = 0,
    bytes = 0
  const get: Get = async (url, range) => {
    signal.throwIfAborted()
    calls++
    bytes += range?.length ?? 0
    if (calls > 24 || bytes > 32 * 1024 * 1024) throw Error('Imagery request limit reached. Select a smaller area.')
    const response = await fetch(url, {
      credentials: 'omit',
      headers: range ? { Range: `bytes=${range.offset}-${range.offset + range.length - 1}` } : undefined,
      signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
    }).catch(() => {
      signal.throwIfAborted()
      throw new Unreachable('Could not connect to the Sentinel-2 imagery service.')
    })
    if (!response.ok) throw Error(`Sentinel-2 imagery returned HTTP ${response.status}. Try again later.`)
    if (range && response.status !== 206) {
      await response.body?.cancel()
      throw Error('Sentinel-2 server did not provide a byte range.')
    }
    return response
  }
  try {
    return await sampleArea(grid, year, 'earth', get, signal)
  } catch (error) {
    // Only switch provider on network/CORS failure before tile data arrives.
    if (!(error instanceof Unreachable) || calls > 2) throw error
    return sampleArea(grid, year, 'pc', get, signal)
  }
}
