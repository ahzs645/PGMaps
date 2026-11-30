import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

/** The cases on the map, and every case's findings in one table. */
export type ReviewPane = 'map' | 'summary'
export type ReviewPreset = 'map-summary' | 'map' | 'summary'

export const REVIEW_WORKSPACE: TiledWorkspaceConfig<ReviewPane, ReviewPreset> = {
  namespace: 'legal-review',
  defaultPreset: 'map-summary',
  panes: [
    { id: 'map', label: 'Map' },
    { id: 'summary', label: 'Findings by case' },
  ],
  presets: [
    { id: 'map-summary', label: 'Map · findings', hidden: [], thumbnail: ['row-span-2', 'row-span-2'] },
    { id: 'map', label: 'Map only', hidden: ['summary'], thumbnail: ['col-span-2 row-span-2'] },
    { id: 'summary', label: 'Findings only', hidden: ['map'], thumbnail: ['col-span-2 row-span-2'] },
  ],
}

/** Map | findings: one tree in every preset, so the map stays mounted. */
export const REVIEW_COLUMNS: TileColumnSpec<ReviewPane>[] = [
  { id: 'map-column', label: 'map', size: 1.2, min: 280, panes: [{ id: 'map', label: 'map', min: 220 }] },
  { id: 'summary-column', label: 'findings', size: 1, min: 300, panes: [{ id: 'summary', label: 'findings by case' }] },
]
