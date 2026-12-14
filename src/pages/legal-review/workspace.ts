import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

/**
 * The selected case's review, which is the work, and the cases on the map beside it. Every case's counts are in the
 * Cases list and the releases a case reads are step 3 and the review's own *Releases in use*: neither is a pane.
 */
export type ReviewPane = 'review' | 'map'
export type ReviewPreset = 'review-map' | 'review-only' | 'map-only'

export const REVIEW_WORKSPACE: TiledWorkspaceConfig<ReviewPane, ReviewPreset> = {
  namespace: 'legal-review',
  defaultPreset: 'review-map',
  panes: [
    { id: 'review', label: 'Review' },
    { id: 'map', label: 'Map' },
  ],
  presets: [
    { id: 'review-map', label: 'Review · map', hidden: [], thumbnail: ['row-span-2', 'row-span-2'] },
    { id: 'review-only', label: 'Review only', hidden: ['map'], thumbnail: ['col-span-2 row-span-2'] },
    { id: 'map-only', label: 'Map only', hidden: ['review'], thumbnail: ['col-span-2 row-span-2'] },
  ],
}

/** Review | map: one tree in every preset, so the map stays mounted. The review takes the wider share. */
export const REVIEW_COLUMNS: TileColumnSpec<ReviewPane>[] = [
  { id: 'review-column', label: 'review', size: 1.5, min: 360, panes: [{ id: 'review', label: 'review', min: 240 }] },
  { id: 'cases-map-column', label: 'map', size: 1, min: 260, panes: [{ id: 'map', label: 'map', min: 220 }] },
]
