import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

/** The cases on the map, every case's findings in one table, and the packages the selected case reads. */
export type ReviewPane = 'map' | 'summary' | 'packages'
export type ReviewPreset = 'map-summary' | 'map' | 'summary' | 'packages'

export const REVIEW_WORKSPACE: TiledWorkspaceConfig<ReviewPane, ReviewPreset> = {
  namespace: 'legal-review',
  defaultPreset: 'map-summary',
  panes: [
    { id: 'map', label: 'Map' },
    { id: 'summary', label: 'Findings by case' },
    { id: 'packages', label: 'Packages' },
  ],
  presets: [
    {
      id: 'map-summary',
      label: 'Map · findings · packages',
      hidden: [],
      thumbnail: ['row-span-2', '', ''],
    },
    { id: 'map', label: 'Map only', hidden: ['summary', 'packages'], thumbnail: ['col-span-2 row-span-2'] },
    { id: 'summary', label: 'Findings and packages', hidden: ['map'], thumbnail: ['col-span-2', 'col-span-2'] },
    { id: 'packages', label: 'Packages only', hidden: ['map', 'summary'], thumbnail: ['col-span-2 row-span-2'] },
  ],
}

/** Map | findings over packages: one tree in every preset, so the map stays mounted. */
export const REVIEW_COLUMNS: TileColumnSpec<ReviewPane>[] = [
  { id: 'map-column', label: 'map', size: 1.1, min: 280, panes: [{ id: 'map', label: 'map', min: 220 }] },
  {
    id: 'summary-column',
    label: 'findings',
    size: 1.2,
    min: 320,
    panes: [
      { id: 'summary', label: 'findings by case', size: 0.8, min: 140 },
      { id: 'packages', label: 'packages', size: 1.4, min: 200 },
    ],
  },
]
