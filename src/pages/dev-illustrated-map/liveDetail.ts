import { DEFAULT_LIVE_DENSITY, type LiveDensity } from '@/lib/illustratedMap/liveDensity'

/** What the live map adds to the drawing's layers as it zooms, each on unless switched off. */
export interface LiveDetail {
  /** `grow`: strokes part and multiply with the zoom. `tiles`: the drawing's hatch, redrawn at each whole zoom. */
  hatch: 'grow' | 'tiles'
  /** Strokes heavier on slopes turned from the light: off, or the sunlit slopes read as pale patches. */
  shade: boolean
  trees: boolean
  mountains: boolean
  rivers: boolean
  /** The two kinds of road, under the drawing's *Highways and connections* switch. */
  highways: boolean
  connections: boolean
  coast: boolean
  names: boolean
  /** How thickly each stands. */
  density: LiveDensity
}
export const DEFAULT_LIVE_DETAIL: LiveDetail = {
  hatch: 'grow',
  shade: false,
  trees: true,
  mountains: true,
  rivers: true,
  highways: true,
  connections: true,
  coast: true,
  names: true,
  density: DEFAULT_LIVE_DENSITY,
}
