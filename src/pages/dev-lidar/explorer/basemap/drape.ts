import {
  DEFAULT_RELIEF_SETTINGS,
  demHeightStep,
  lngLatToMercator,
  reliefRgba,
  reliefStretch,
  reliefValues,
  softenRounding,
  type GroundWindow,
} from '@pgmaps/geo-toolkit/terrain'
import { readGround } from '@/features/relief-lens/ground'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { WAYBACK_MAX_TILE_ZOOM } from '@/lib/wayback'
import { detailZoom, findImagery, plainFetch, type DatedImagery } from './imagery'
import {
  fromPicture,
  groundMesh,
  piecesOf,
  relativeGround,
  rimAlpha,
  sampleGround,
  tilesOver,
  type Place,
  type Tile,
} from './place'

/** Requests to the tile host at once. It is a public service. */
const AT_ONCE = 8
const TILE_TIMEOUT_MS = 20_000
/** From shade to lit slopes, in muted greens and sand that leave the returns the brightest thing in the scene. */
const RELIEF_COLOURS = ['#25302d', '#4d5b53', '#808a7c', '#a9ab98', '#cfccb8']
/** Share of the full range from shade to light that the colours span at least. */
const LEAST_CONTRAST = 0.25

/** A coarse pointer is nearly always a phone or tablet, which has less graphics memory. */
const pictureSide = () => (window.matchMedia?.('(pointer: coarse)').matches ? 2048 : 3072)

export interface Surface {
  positions: Float32Array
  uvs: Float32Array
  /** Null when no heights could be read and the ground is drawn level. */
  terrain: { window: GroundWindow; reference: number } | null
}

export async function loadSurface(place: Place, signal: AbortSignal): Promise<Surface> {
  const read = await readGround(place.lngLat, place.metres + 20, { signal }).catch((error) => {
    signal.throwIfAborted()
    console.warn('Basemap terrain', error)
    return null
  })
  signal.throwIfAborted()
  const step = read?.demZoom ? demHeightStep(MAPTERHORN_DEM, read.demZoom) : 0
  const window = read && { ...read, elevations: softenRounding(read, step) }
  const heights = window && relativeGround((x, y) => sampleGround(window, place.toLngLat([x, y])), place.footprint)
  return {
    ...groundMesh(place, heights?.at ?? (() => 0)),
    terrain: window && heights && { window, reference: heights.reference },
  }
}

function blank(side: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = side
  const context = canvas.getContext('2d')
  if (!context) throw Error('This browser could not prepare the ground picture.')
  context.imageSmoothingQuality = 'high'
  return context
}

function paint(
  context: CanvasRenderingContext2D,
  image: ImageBitmap | HTMLCanvasElement,
  box: readonly [number, number, number, number],
  place: Place,
  middle = false,
) {
  for (const { from, to } of piecesOf(box, [image.width, image.height], place, context.canvas.width, middle))
    context.drawImage(image, ...from, ...to)
}

/** A still copy with its rim faded, for the GPU. The canvas stays as it is so that more can be painted on it. */
async function finish(context: CanvasRenderingContext2D, place: Place) {
  const size = 256
  const mask = blank(size)
  const pixels = mask.createImageData(size, size)
  const at = Array.from({ length: size }, (_, i) => fromPicture((i + 0.5) / size, place))
  at.forEach((y, row) => at.forEach((x, column) => (pixels.data[(row * size + column) * 4 + 3] = 255 * rimAlpha(x, y))))
  mask.putImageData(pixels, 0, 0)
  const side = context.canvas.width
  const copy = blank(side)
  copy.drawImage(context.canvas, 0, 0)
  copy.globalCompositeOperation = 'destination-in'
  copy.drawImage(mask.canvas, 0, 0, side, side)
  return createImageBitmap(copy.canvas)
}

/** Paints each tile as it arrives and says how many did not. One that fails leaves what was under it. */
async function paintTiles(
  context: CanvasRenderingContext2D,
  template: string,
  tiles: Tile[],
  place: Place,
  signal: AbortSignal,
  middle = false,
) {
  let missing = 0,
    next = 0
  const work = async () => {
    while (next < tiles.length) {
      const { z, x, y } = tiles[next++]
      try {
        const url = template.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`)
        const response = await plainFetch(url, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(TILE_TIMEOUT_MS)]),
        })
        if (!response.ok) throw Error('HTTP ' + response.status)
        const image = await createImageBitmap(await response.blob())
        const n = 2 ** z
        if (!signal.aborted) paint(context, image, [x / n, y / n, (x + 1) / n, (y + 1) / n], place, middle)
        image.close()
      } catch {
        signal.throwIfAborted()
        missing++
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, tiles.length) }, work))
  signal.throwIfAborted()
  return missing
}

export interface ImageryPicture extends DatedImagery {
  image: ImageBitmap
  /** Tiles that could not be read, of all that were asked for. */
  missing: number
  tiles: number
  zoom: number
}

/** The whole disc first, then the sharper middle. `show` gets each picture when it is complete. */
export async function drawImagery(
  place: Place,
  day: string,
  signal: AbortSignal,
  show: (picture: ImageryPicture, done: boolean) => void,
) {
  const found = await findImagery(place.lngLat, day, signal)
  const fine = detailZoom(found, place.lngLat, signal).catch(() => null)
  const context = blank(pictureSide())
  const wide = tilesOver(place, WAYBACK_MAX_TILE_ZOOM)
  let missing = await paintTiles(context, found.release.tiles, wide, place, signal)
  if (missing === wide.length) throw Error('None of the imagery tiles could be read.')
  const zoom = await fine
  signal.throwIfAborted()
  const picture = {
    ...found,
    missing,
    tiles: wide.length,
    zoom: WAYBACK_MAX_TILE_ZOOM,
    image: await finish(context, place),
  }
  signal.throwIfAborted()
  show(picture, zoom === null)
  if (zoom === null) return
  const middle = tilesOver(place, zoom, true)
  missing += await paintTiles(context, found.release.tiles, middle, place, signal, true)
  const image = await finish(context, place)
  signal.throwIfAborted()
  show({ ...picture, image, missing, tiles: wide.length + middle.length, zoom }, true)
}

/** Shaded relief of the same heights the ground is built from, lit from eight directions. */
export async function drawRelief(place: Place, ground: GroundWindow) {
  const values = reliefValues(ground, { ...DEFAULT_RELIEF_SETTINGS, view: 'multi-hillshade' })
  // Spread the light found here over the colours, but leave nearly level ground looking level.
  const [low, high] = reliefStretch(values, 0.01) ?? [0, 1]
  const spare = Math.max(0, LEAST_CONTRAST - (high - low)) / 2
  const pixels = reliefRgba(values, { range: [low - spare, high + spare], gamma: 1, ramp: RELIEF_COLOURS })
  const canvas = document.createElement('canvas')
  canvas.width = ground.width
  canvas.height = ground.height
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), ground.width, ground.height), 0, 0)
  const context = blank(2048)
  const [west, south, east, north] = ground.bounds
  paint(context, canvas, [...lngLatToMercator(west, north), ...lngLatToMercator(east, south)], place)
  return finish(context, place)
}
