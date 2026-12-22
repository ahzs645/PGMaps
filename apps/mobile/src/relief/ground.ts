/**
 * The finest open ground for a place in Canada, as a grid the relief maths can read. NRCan's 1 m
 * mosaic of laser-measured bare earth (HRDEM) covers valleys, towns and forest districts that have
 * been flown; everywhere else its 30 m model (MRDEM) is the best there is, and the answer says so.
 * Both are cloud-optimized files on one public bucket under the Open Government Licence – Canada.
 * The elevation tiles the maps draw 3D from are WebP, which the app has no decoder for.
 */
import proj4 from 'proj4'
import { cogWindow, levelCell, openCog, readCogWindow, type Cog, type ReadRange } from './cog'
import type { Quad, ReliefGrid } from './picture'

const BUCKET = 'https://canelevation-dem.s3.ca-central-1.amazonaws.com/'
const MOSAIC = BUCKET + 'hrdem-mosaic-1m/'
const COARSE = BUCKET + 'mrdem-30/mrdem-30-dtm.tif'
const CATALOGUE = 'https://datacube.services.geo.ca/stac/api/search'
/** NAD83(CSRS) / Canada Atlas Lambert, EPSG:3979: both files' grid. */
const LAMBERT =
  '+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs'
const projection = proj4('EPSG:4326', LAMBERT)

export const GROUND_LICENCE = 'Contains information licensed under the Open Government Licence – Canada'
/** A picture this many cells a side reads up to nine tiles, about 1 MB each at 1 m. */
const CELLS = 512
const COARSE_CELLS = 256
/** Widths of ground offered, metres. Each doubles the last and is drawn from cells twice as wide. */
export const GROUND_WIDTHS = [500, 1000, 2000, 4000] as const
export type GroundWidth = (typeof GROUND_WIDTHS)[number]

export interface ReliefGround extends ReliefGrid {
  /** `fine` is laser-measured ground; `coarse` is the 30 m model. */
  source: 'fine' | 'coarse'
  credit: string
  /** Share of the picture that has ground, 0 to 1. */
  covered: number
  lowest: number
  highest: number
}

export interface GroundReads {
  range: ReadRange
  json: (url: string, signal: AbortSignal) => Promise<unknown>
}

/** Straight-line metres between two nearby places. */
function apart([lng0, lat0]: readonly number[], [lng1, lat1]: readonly number[]) {
  const rad = Math.PI / 180
  const x = (lng1 - lng0) * rad * Math.cos(((lat0 + lat1) / 2) * rad),
    y = (lat1 - lat0) * rad
  return Math.hypot(x, y) * 6371008.8
}

function placed(cog: Cog, level: number, center: readonly [number, number], cells: number) {
  const window = cogWindow(cog, level, ...(projection.forward([...center]) as [number, number]), cells)
  const cell = levelCell(cog, level)
  const west = cog.west + window.col * cell,
    north = cog.north - window.row * cell,
    side = cells * cell
  const lngLat = (x: number, y: number) => projection.inverse([x, y]) as [number, number]
  const coordinates: Quad = [
    lngLat(west, north),
    lngLat(west + side, north),
    lngLat(west + side, north - side),
    lngLat(west, north - side),
  ]
  // The projection leans about 25° at Prince George, and its metres are a few percent short there.
  const top = lngLat(west + side / 2, north),
    foot = lngLat(west + side / 2, north - side)
  const east = (top[0] - foot[0]) * Math.cos((center[1] * Math.PI) / 180)
  return {
    window,
    coordinates,
    north: (Math.atan2(east, top[1] - foot[1]) * 180) / Math.PI,
    cellSizeMeters: apart(top, foot) / cells,
  }
}

/** Where the 1 m mosaic has files for a small box round the place. */
async function mosaics(center: readonly [number, number], reads: GroundReads, signal: AbortSignal) {
  const [lng, lat] = center,
    pad = 0.02
  const box = [lng - pad * 2, lat - pad, lng + pad * 2, lat + pad].map((n) => n.toFixed(5)).join(',')
  const answer = (await reads.json(CATALOGUE + '?collections=hrdem-mosaic-1m&limit=5&bbox=' + box, signal)) as {
    features?: { assets?: { dtm?: { href?: string } }; properties?: { 'proj:epsg'?: number } }[]
  }
  if (!Array.isArray(answer?.features)) throw Error('NRCan’s elevation catalogue could not be read.')
  return answer.features.flatMap(({ assets, properties }) => {
    const href = assets?.dtm?.href
    return href?.startsWith(MOSAIC) && properties?.['proj:epsg'] === 3979 ? [href] : []
  })
}

export interface GroundReader {
  read(center: readonly [number, number], width: GroundWidth, signal: AbortSignal): Promise<ReliefGround>
}

/** Keeps the files' headers between places, so a second picture nearby reads its tiles alone. */
export function groundReader(reads: GroundReads): GroundReader {
  const files = new Map<string, Cog>()
  const open = async (url: string, signal: AbortSignal) => {
    const cog = files.get(url) ?? (await openCog(url, reads.range, signal))
    files.set(url, cog)
    return cog
  }
  return {
    async read(center, width, signal) {
      const finish = (
        place: ReturnType<typeof placed>,
        cells: number,
        elevations: Float32Array,
        source: ReliefGround['source'],
      ): ReliefGround | null => {
        let count = 0,
          lowest = Infinity,
          highest = -Infinity
        for (const z of elevations)
          if (z === z) {
            count++
            if (z < lowest) lowest = z
            if (z > highest) highest = z
          }
        if (!count) return null
        const { coordinates, north, cellSizeMeters } = place
        return {
          width: cells,
          height: cells,
          elevations,
          coordinates,
          north,
          cellSizeMeters,
          source,
          credit: source === 'fine' ? 'NRCan laser-measured ground' : 'NRCan 30 m ground',
          covered: count / elevations.length,
          lowest,
          highest,
        }
      }
      const level = GROUND_WIDTHS.indexOf(width)
      let place: ReturnType<typeof placed> | undefined
      const elevations = new Float32Array(CELLS * CELLS).fill(NaN)
      for (const href of await mosaics(center, reads, signal)) {
        const cog = await open(href, signal)
        if (cog.cell !== 1 || cog.levels.length <= level)
          throw Error('This elevation file has a layout Field cannot read.')
        place = placed(cog, level, center, CELLS)
        const part = await readCogWindow(cog, place.window, reads.range, signal)
        for (let i = 0; i < part.length; i++) if (part[i] === part[i]) elevations[i] = part[i]
      }
      const fine = place && finish(place, CELLS, elevations, 'fine')
      // A sliver of fine ground at one edge is not a picture of this place.
      if (fine && fine.covered >= 0.2) return fine
      if (signal.aborted) throw Error('Cancelled')
      const cog = await open(COARSE, signal)
      const wide = placed(cog, 0, center, COARSE_CELLS)
      const coarse = finish(wide, COARSE_CELLS, await readCogWindow(cog, wide.window, reads.range, signal), 'coarse')
      if (!coarse) throw Error('NRCan has no ground here. Move the map to a place in Canada.')
      return coarse
    },
  }
}
