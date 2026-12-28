/** What the page and the poster's worker say to each other. DOM-free. */
import type { SheetPicture } from '@/lib/mapSheet/sheetFormats'
import type { SkiHill } from '../skiHill'
import type { TrailPicture } from '../trailMap'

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
  /** Pixels of the picture to one of the page. */
  dots: number
}
export type PosterPicture = Omit<TrailPicture, 'images' | 'id'>
export type PosterAnswer =
  | { kind: 'stage'; stage: string }
  /**
   * `images`: the poster, then copies of it each half the size, to be drawn small without breaking up. `sheet`: the same
   * poster for the shared export, its lines and names as lines and text over the painted ground.
   */
  | {
      kind: 'done'
      images: ImageBitmap[]
      picture: PosterPicture
      sheet: SheetPicture
      unnamed: string[]
      seconds: number
    }
  | { kind: 'failed'; message: string }

export const POSTER_W = 2400
export const POSTER_H = 2700
