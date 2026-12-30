/**
 * Whether two files are the same picture, saved again: smaller, squeezed by a chat app, or from another program. Its
 * contents are other bytes then, so `hash` does not know it. No DOM.
 *
 * Of 240 campus photos made smaller and saved badly, 95% are no more than 19 signs from their own copy, and 0.999 alike
 * by `likeness`. Of the 2,840 in the library, among them walks with a photo at every step, the two nearest of different
 * pictures are 33 apart. A few bad copies are missed that way, and no photo is taken for another.
 */
import { glanceOf, likeness, type Glance } from './glance'
import { placeOf, type LibraryPhoto } from './library'

const LIKE = 0.998
const SIDE = 16
const SIGNS_OFF = 25

export interface Print {
  glance: Glance
  /** Whether it gets lighter to the right, at 16 by 16 places. */
  signs: Uint8Array
  /** Width over height. */
  shape: number
}

export function printOf(pixels: Pick<ImageData, 'data' | 'width' | 'height'>): Print {
  const { data, width, height } = pixels
  const sums = new Float64Array((SIDE + 1) * SIDE)
  const counts = new Float64Array(sums.length)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const cell = Math.floor((y * SIDE) / height) * (SIDE + 1) + Math.floor((x * (SIDE + 1)) / width)
      const at = 4 * (y * width + x)
      sums[cell] += 0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2]
      counts[cell]++
    }
  const light = sums.map((sum, i) => sum / Math.max(1, counts[i]))
  const signs = new Uint8Array(SIDE * SIDE)
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++)
      signs[y * SIDE + x] = light[y * (SIDE + 1) + x + 1] > light[y * (SIDE + 1) + x] ? 1 : 0
  return { glance: glanceOf(pixels), signs, shape: width / height }
}

export const signsOff = (a: Print, b: Print) => a.signs.reduce((sum, one, i) => sum + Number(one !== b.signs[i]), 0)
export const samePicture = (a: Print, b: Print) =>
  Math.abs(Math.log(a.shape / b.shape)) < 0.02 && likeness(a.glance, b.glance) >= LIKE && signsOff(a, b) <= SIGNS_OFF

/** Which of the new pictures are one that was here, or one of the new ones before it. */
export function copiesAmong(fresh: readonly string[], prints: ReadonlyMap<string, Print>): Copy[] {
  const isNew = new Set(fresh)
  const all = [...prints].filter(([id]) => !isNew.has(id))
  return fresh.flatMap((id) => {
    const print = prints.get(id)
    if (!print) return []
    const same = all.find(([, other]) => samePicture(print, other))
    all.push([id, print])
    return same ? [{ id, of: same[0] }] : []
  })
}

/** What is to be done with a new file of a picture that was here. */
export type Keep = 'here' | 'new' | 'both'
export interface Copy {
  id: string
  /** The one that was here. */
  of: string
}
const pixels = ({ width = 0, height = 0 }: LibraryPhoto) => width * height
/** By how much the new one is larger, along a side: 1 where the two are the same size, or it is not known. */
export const larger = (here: LibraryPhoto, fresh: LibraryPhoto) =>
  pixels(here) && pixels(fresh) ? Math.sqrt(pixels(fresh) / pixels(here)) : 1

/**
 * The record that is left of the two, which is always the one that was here, with its place, words and notes. What only
 * the new file knows, as a camera's own file does beside one from a chat, fills its gaps. With `file` it gets the new file too.
 */
export function oneOfTwo(here: LibraryPhoto, fresh: LibraryPhoto, file: boolean): LibraryPhoto {
  const { time, phone, taken, camera, spot, level, how, check, hash, copy, width, height } = fresh
  return {
    ...(time && { time }),
    ...(phone && { phone }),
    ...(taken && { taken }),
    ...(!placeOf(here) && { camera, spot, how, check }),
    ...(level && { level }),
    ...here,
    ...(file && {
      hash,
      copy,
      // Points are paired on the photo at the size it had.
      ...(!here.points && { width, height }),
    }),
  }
}
