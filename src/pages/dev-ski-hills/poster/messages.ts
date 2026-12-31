/** What the page and the poster's worker say to each other. */
import type { SheetPicture } from '@/lib/mapSheet/sheetFormats'
import type { SkiHill } from '../skiHill'
import type { TrailPicture } from '../trailMap'
import type { Box } from './pen'

export interface PosterFiles {
  land: string
  cover: string
  trees: string
  roads: string | null
  buildings: string | null
  font: string
}
export interface PosterRequest {
  hill: SkiHill
  name: string
  /** The credit for the trees, without links. */
  credit: string
  files: PosterFiles
  /** The way it looks, from north; null lets the painter find the best. */
  bearing: number | null
  layout: PosterLayout
  /** Pixels of the picture to one of the page. */
  dots: number
}
export type PosterPicture = Omit<TrailPicture, 'images' | 'id'>
/** Where to replace the stock title and extend the key without repainting the hill. */
export interface SignSpace {
  title: Box
  key: Box
  background: ImageData
}

export type PosterAnswer =
  | { kind: 'stage'; stage: string }
  /**
   * `images`: the poster, then copies of it each half the size, to be drawn small without breaking up. `sheet`: the same
   * poster for the shared export, its lines and names as lines and text over the painted ground.
   */
  | {
      kind: 'done'
      images: ImageBitmap[]
      signSpace?: SignSpace
      picture: PosterPicture
      sheet: SheetPicture
      unnamed: string[]
      seconds: number
    }
  | { kind: 'failed'; message: string }

export const POSTER_W = 2400
export const POSTER_H = 2700
export type PosterLayout = 'poster' | 'sign'
export const SIGN_INCHES = 36
export const SIGN_SIDE = 2700
/** Keep user additions inside the rails and off the credits. */
export const INSIDE = { min: 135, right: SIGN_SIDE - 135, bottom: SIGN_SIDE - 235 }
export const TITLE_MARGIN = 16
export const KEY_BORDER = '#a8bc3b'

/** Keep the sign's physical size independent of the screen. Its web copy is 75 pixels per inch. */
export function posterSize(layout: PosterLayout, dots: number) {
  if (layout === 'sign') return { w: SIGN_SIDE, h: SIGN_SIDE, points: (SIGN_INCHES * 72) / SIGN_SIDE }
  return { w: POSTER_W, h: POSTER_H, points: (dots * 72) / 150 }
}
