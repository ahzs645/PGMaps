/**
 * The closed ground of the area last looked at, kept in memory for the map a block is drawn on. It is
 * a picture and the streams only: nothing is stored, and it goes when the page is reloaded.
 */
import { TIMBER } from './classes'
import type { Frame } from './grid'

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
