/** What the live map adds to the drawing's layers as it zooms, each on unless switched off. */
export interface LiveDetail {
  /** `grow`: strokes part and multiply with the zoom. `tiles`: the drawing's hatch, redrawn at each whole zoom. */
  hatch: 'grow' | 'tiles'
  /** Strokes heavier on slopes turned from the light. */
  shade: boolean
  trees: boolean
  mountains: boolean
  rivers: boolean
  coast: boolean
  names: boolean
}
export const DEFAULT_LIVE_DETAIL: LiveDetail = {
  hatch: 'grow',
  shade: true,
  trees: true,
  mountains: true,
  rivers: true,
  coast: true,
  names: true,
}
