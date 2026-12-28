/**
 * The closed ground of the area last looked at, kept in memory for the map a block is drawn on. It is
 * a picture and the streams only: nothing is stored, and it goes when the page is reloaded.
 */
import { mercatorY } from '@/lib/mapSheet/scale'
import { pointInPolygons } from '@/lib/geo/pointInRing'
import { TIMBER } from './classes'
import type { Frame } from './grid'

type Shape = GeoJSON.Polygon | GeoJSON.MultiPolygon

export interface CarriedGround {
  name: string
  /** Closed ground in grey, open aspen or birch in yellow, the rest clear. */
  picture: ImageData
  corners: [number, number][]
  streams: GeoJSON.FeatureCollection
}
export const STREAM_COLOR = '#2f7fc1'
export const CLOSED_COLOR = '#6b7280'
const BROADLEAF = TIMBER.findIndex(({ short }) => short.startsWith('aspen'))
export const BROADLEAF_COLOR = TIMBER[BROADLEAF].color

let held: CarriedGround | undefined
export const carry = (ground: CarriedGround) => void (held = ground)
export const carried = () => held

export function closedPicture(
  { cols, rows, cells }: Frame,
  open: Uint8Array,
  inside: Uint8Array,
  timber?: Uint8Array,
): ImageData {
  const image = new ImageData(cols, rows)
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const [closed, leafy] = [rgb(CLOSED_COLOR), rgb(BROADLEAF_COLOR)]
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]
    if (cell < 0 || !inside[cell]) image.data.set([...closed, 255], i * 4)
    else if (!open[cell]) image.data.set([...closed, 255], i * 4)
    else if (timber?.[cell] === BROADLEAF) image.data.set([...leafy, 255], i * 4)
  }
  return image
}

/**
 * The share of a drawn shape on closed ground, from the picture's pixels whose middles lie in it.
 * Undefined where part of the shape is off the picture, or the shape holds no pixel, so it is not said to be open.
 */
export function closedShare({ picture, corners }: Pick<CarriedGround, 'picture' | 'corners'>, shape: Shape) {
  const { width, height, data } = picture
  const [[west, north], , [east, south]] = corners
  const [top, bottom] = [mercatorY(north), mercatorY(south)]
  const polygons = (shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates).map((rings) =>
    rings.map((ring) =>
      ring.map(([lng, lat]): [number, number] => [
        ((lng - west) / (east - west)) * width,
        ((mercatorY(lat) - top) / (bottom - top)) * height,
      ]),
    ),
  )
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of polygons.flat(2)) {
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  if (!(x0 >= 0 && y0 >= 0 && x1 <= width && y1 <= height)) return
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(CLOSED_COLOR.slice(i, i + 2), 16))
  let [all, closed] = [0, 0]
  for (let y = Math.floor(y0); y < y1; y++)
    for (let x = Math.floor(x0); x < x1; x++) {
      if (!pointInPolygons(x + 0.5, y + 0.5, polygons)) continue
      all++
      const i = (y * width + x) * 4
      if (data[i + 3] && data[i] === r && data[i + 1] === g && data[i + 2] === b) closed++
    }
  return all ? closed / all : undefined
}
