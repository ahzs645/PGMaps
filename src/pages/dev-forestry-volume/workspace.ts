import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

/** The volume map, the estimates compared, and every pathway's state for the area. */
export type VolumePane = 'map' | 'results' | 'methods'
export type VolumePreset = 'map-results' | 'map' | 'results'

export const VOLUME_WORKSPACE: TiledWorkspaceConfig<VolumePane, VolumePreset> = {
  namespace: 'timber-volume',
  defaultPreset: 'map-results',
  panes: [
    { id: 'map', label: 'Volume map' },
    { id: 'results', label: 'Estimates' },
    { id: 'methods', label: 'Methods' },
  ],
  presets: [
    { id: 'map-results', label: 'Map · estimates · methods', hidden: [], thumbnail: ['row-span-2', '', ''] },
    { id: 'map', label: 'Map only', hidden: ['results', 'methods'], thumbnail: ['col-span-2 row-span-2'] },
    { id: 'results', label: 'Estimates and methods', hidden: ['map'], thumbnail: ['col-span-2', 'col-span-2'] },
  ],
}

/** Map | estimates over methods: one tree in every preset, so the map stays mounted. */
export const VOLUME_COLUMNS: TileColumnSpec<VolumePane>[] = [
  { id: 'map-column', label: 'map', size: 1.3, min: 280, panes: [{ id: 'map', label: 'map', min: 220 }] },
  {
    id: 'results-column',
    label: 'estimates',
    size: 1,
    min: 320,
    panes: [
      { id: 'results', label: 'estimates', size: 1.3, min: 160 },
      { id: 'methods', label: 'methods', size: 1, min: 140 },
    ],
  },
]
