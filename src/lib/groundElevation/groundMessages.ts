/** What the page and the ground worker say to each other. */
import type { Spacing } from './groundTile'

/** `best` mixes LiDAR into the general elevation where there is any. */
export type GroundSource = 'best' | 'general'
export interface GroundSettings {
  source: GroundSource
  spacing: Spacing
}
/** `general` and `lidar` are each source's own contours. */
export const TILE_KINDS = ['heights', 'slope', 'general', 'lidar', 'coverage'] as const
export type TileKind = (typeof TILE_KINDS)[number]

/** Shares of the view, 0 to 1. */
export interface View {
  nrcan: number
  own: number
  /** NRCan did not answer, so its LiDAR may be here and not shown. */
  unread: boolean
}
type Bounds = [west: number, south: number, east: number, north: number]

export type ToWorker =
  | { type: 'settings'; settings: GroundSettings }
  | { type: 'tile'; id: number; kind: TileKind; z: number; x: number; y: number }
  | { type: 'look'; id: number; bounds: Bounds }
  | { type: 'file'; key: string; file: Blob; name: string }
  | { type: 'forget'; key: string }

export type FromWorker =
  | { type: 'tile'; id: number; data: ImageBitmap | ArrayBuffer }
  | { type: 'tile'; id: number; error: string }
  | { type: 'look'; id: number; view: View }
  | { type: 'sharper'; tiles: [z: number, x: number, y: number][] }
  | { type: 'file'; key: string; bounds: Bounds; cellM: number }
  | { type: 'file'; key: string; error: string }
