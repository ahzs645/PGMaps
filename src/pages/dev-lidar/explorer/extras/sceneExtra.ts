import type { ReactNode } from 'react'
import type { SceneGeometry } from '@pgmaps/geo-toolkit/visualizations/react'
import type { Bounds } from '../sceneData'

/**
 * Layers of the scene that do not come from the loaded returns. Each one lives in its own folder as a hook (its
 * data, settings and pick) and a row for the Layers panel, and hands the scene this description of itself.
 */
export const EXTRA_KEYS = ['basemap', 'source', 'branches', 'scanner', 'occlusion'] as const
export type ExtraKey = (typeof EXTRA_KEYS)[number]

export const EXTRA_NAMES: Record<ExtraKey, string> = {
  basemap: 'basemap',
  source: 'source voxels',
  branches: 'tree models',
  scanner: 'scanner path',
  occlusion: 'occlusion voxels',
}

/** Everything is in the plot's local metres: X east and Y north of `cloud.origin`, Z in the heights of the returns. */
export interface ExtraGeometry {
  /** Pick indices count from 0 within this layer, whichever of the three buffers they are in. -1 cannot be picked. */
  points?: SceneGeometry
  lines?: SceneGeometry
  triangles?: SceneGeometry
}

/** An image draped over a mesh, drawn below everything else. It is scenery: it is never picked and never fitted. */
export interface SceneGround {
  positions: Float32Array
  uvs: Float32Array
  image: TexImageSource
  /** Strength over the background in [0, 1]. Defaults to 1. */
  opacity?: number
}

export interface SceneExtra {
  key: ExtraKey
  visible: boolean
  show: (visible: boolean) => void
  /** Null while hidden, loading or empty. Keep the arrays stable: a new one is uploaded to the GPU again. */
  geometry: ExtraGeometry | null
  ground?: SceneGround | null
  /** What the camera should fit besides the plot. Leave it out for scenery. */
  bounds?: Bounds | null
  /** A few words for the status bar, such as "412 cylinders". */
  summary?: string
  /** An item of this layer was clicked. `clear` runs when anything else is picked. */
  pick?: (item: number) => void
  clear?: () => void
  /** The card of the picked item, in the place of the returns' inspection panel. Null when nothing is picked. */
  inspection?: ReactNode
  /** Its key in the scene's legend. Say here when the data is synthetic. */
  legend?: ReactNode
  /** Settings for a shared link as `&name=value` pairs. Never local files or anything read from one. */
  code?: string
}

/** What a layer starts from. `start` is true when the link that opened the plot names it. */
export interface ExtraStart {
  hash: string
  start: boolean
}

/** Raster cells start at 1 << 29. Each extra layer has its own block of pick numbers above them. */
export const EXTRA_PICKS = 1 << 30
export const EXTRA_BLOCK = 1 << 26

export function extraAt(list: readonly SceneExtra[], index: number) {
  if (index < EXTRA_PICKS) return null
  const extra = list[Math.floor((index - EXTRA_PICKS) / EXTRA_BLOCK)]
  return extra ? { extra, item: (index - EXTRA_PICKS) % EXTRA_BLOCK } : null
}
