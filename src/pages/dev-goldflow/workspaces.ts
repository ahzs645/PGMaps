import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

const everything = { label: 'Everything', hidden: [], thumbnail: ['', '', '', ''] } as const

export type FlowPane = 'map' | 'along' | 'table' | 'time' | 'sizes'
export const FLOW: TiledWorkspaceConfig<FlowPane, 'all' | 'map'> = {
  namespace: 'goldflow-transport',
  defaultPreset: 'all',
  panes: [
    { id: 'map', label: 'Map' },
    { id: 'along', label: 'Along the creek' },
    { id: 'table', label: 'Flows compared' },
    { id: 'time', label: 'Over time' },
    { id: 'sizes', label: 'By size' },
  ],
  presets: [
    { id: 'all', ...everything },
    { id: 'map', label: 'Map and flows', hidden: ['time', 'sizes'], thumbnail: ['row-span-2', ''] },
  ],
}
export const FLOW_COLUMNS: TileColumnSpec<FlowPane>[] = [
  {
    id: 'creek',
    label: 'map and creek',
    size: 1.4,
    min: 360,
    panes: [
      { id: 'map', label: 'map', size: 1.7, min: 220, stackedHeight: 400 },
      { id: 'along', label: 'along the creek', min: 160, stackedHeight: 260 },
    ],
  },
  {
    id: 'numbers',
    label: 'numbers',
    min: 340,
    panes: [
      { id: 'table', label: 'flows compared', size: 0.8, min: 150, stackedHeight: 'auto' },
      { id: 'time', label: 'over time', min: 160, stackedHeight: 280 },
      { id: 'sizes', label: 'by size', min: 160, stackedHeight: 260 },
    ],
  },
]

export type StoragePane = 'map' | 'days' | 'zones' | 'grain' | 'spells' | 'sizes' | 'shelter'
export type StorageLayout = 'all' | 'zones' | 'grain'
export const STORAGE: TiledWorkspaceConfig<StoragePane, StorageLayout> = {
  namespace: 'goldflow-storage',
  defaultPreset: 'all',
  panes: [
    { id: 'days', label: 'Day by day' },
    { id: 'map', label: 'Map' },
    { id: 'zones', label: 'Along the creek' },
    { id: 'grain', label: 'One grain' },
    { id: 'spells', label: 'Year by year' },
    { id: 'sizes', label: 'By size' },
    { id: 'shelter', label: 'Shelter needed' },
  ],
  presets: [
    { id: 'all', ...everything },
    {
      id: 'zones',
      label: 'Days and creek',
      hidden: ['grain', 'spells', 'sizes', 'shelter'],
      thumbnail: ['row-span-2', '', ''],
    },
    {
      id: 'grain',
      label: 'One grain',
      hidden: ['zones', 'spells', 'sizes', 'shelter'],
      thumbnail: ['', 'row-span-2', ''],
    },
  ],
}
export const STORAGE_COLUMNS: TileColumnSpec<StoragePane>[] = [
  {
    id: 'days',
    label: 'days and creek',
    size: 1.3,
    min: 360,
    panes: [
      { id: 'days', label: 'day by day', min: 220, stackedHeight: 400 },
      { id: 'zones', label: 'along the creek', min: 180, stackedHeight: 300 },
    ],
  },
  {
    id: 'places',
    label: 'map and one grain',
    min: 320,
    panes: [
      { id: 'map', label: 'map', min: 180, stackedHeight: 340 },
      { id: 'grain', label: 'one grain', size: 1.2, min: 240, stackedHeight: 480 },
    ],
  },
  {
    id: 'detail',
    label: 'years and sizes',
    size: 0.85,
    min: 300,
    panes: [
      { id: 'spells', label: 'year by year', size: 0.85, min: 110, stackedHeight: 'auto' },
      { id: 'sizes', label: 'by size', size: 0.8, min: 140, stackedHeight: 'auto' },
      { id: 'shelter', label: 'shelter needed', size: 0.8, min: 140, stackedHeight: 260 },
    ],
  },
]

export type GroundPane = 'map' | 'table' | 'underground' | 'section' | 'log'
export const GROUND: TiledWorkspaceConfig<GroundPane, 'all' | 'hole'> = {
  namespace: 'goldflow-ground',
  defaultPreset: 'all',
  panes: [
    { id: 'map', label: 'Map' },
    { id: 'table', label: 'Table' },
    { id: 'underground', label: '3D view' },
    { id: 'section', label: 'Section along the creek' },
    { id: 'log', label: 'Log by depth' },
  ],
  presets: [
    { id: 'all', ...everything },
    { id: 'hole', label: '3D and log', hidden: ['map', 'table', 'section'], thumbnail: ['row-span-2', 'row-span-2'] },
  ],
}
export const GROUND_COLUMNS: TileColumnSpec<GroundPane>[] = [
  {
    id: 'browse',
    label: 'map and table',
    min: 300,
    panes: [
      { id: 'map', label: 'map', size: 1.3, min: 200, stackedHeight: 360 },
      { id: 'table', label: 'table', min: 160, stackedHeight: 380 },
    ],
  },
  {
    id: 'under',
    label: '3D and section',
    size: 1.2,
    min: 380,
    panes: [
      { id: 'underground', label: '3D view', size: 1.3, min: 220, stackedHeight: 480 },
      { id: 'section', label: 'section', min: 200, stackedHeight: 380 },
    ],
  },
  {
    id: 'log',
    label: 'log',
    size: 0.8,
    min: 300,
    panes: [{ id: 'log', label: 'log by depth', stackedHeight: 'auto' }],
  },
]

export type TrialPane = 'draws' | 'ranges' | 'zones' | 'ranks' | 'beds' | 'bedTable'
export const TRIALS: TiledWorkspaceConfig<TrialPane, 'all' | 'beds'> = {
  namespace: 'goldflow-trials',
  defaultPreset: 'all',
  panes: [
    { id: 'draws', label: 'Travel in each run' },
    { id: 'ranges', label: 'Range of answers' },
    { id: 'zones', label: 'Zones over repeats' },
    { id: 'ranks', label: 'Zones ranked' },
    { id: 'beds', label: 'Side by side' },
    { id: 'bedTable', label: 'One zone in each' },
  ],
  presets: [
    { id: 'all', ...everything },
    { id: 'beds', label: 'Side by side', hidden: ['draws', 'ranges'], thumbnail: ['row-span-2', 'row-span-2'] },
  ],
}
export const TRIAL_COLUMNS: TileColumnSpec<TrialPane>[] = [
  {
    id: 'flow',
    label: 'flow and roughness',
    size: 0.8,
    min: 320,
    panes: [
      { id: 'draws', label: 'travel in each run', size: 1.3, min: 200, stackedHeight: 320 },
      { id: 'ranges', label: 'range of answers', min: 150, stackedHeight: 'auto' },
    ],
  },
  {
    id: 'storage',
    label: 'repeated storage runs',
    min: 340,
    panes: [
      { id: 'zones', label: 'zones over repeats', size: 1.3, min: 200, stackedHeight: 320 },
      { id: 'ranks', label: 'zones ranked', min: 150, stackedHeight: 'auto' },
    ],
  },
  {
    id: 'beds',
    label: 'side by side',
    size: 1.15,
    min: 380,
    panes: [
      { id: 'beds', label: 'side by side', size: 1.3, min: 200, stackedHeight: 340 },
      { id: 'bedTable', label: 'one zone in each', min: 150, stackedHeight: 'auto' },
    ],
  },
]

export type AcrossPane = 'map' | 'section' | 'along' | 'table'
export const ACROSS: TiledWorkspaceConfig<AcrossPane, 'all' | 'section'> = {
  namespace: 'goldflow-across',
  defaultPreset: 'all',
  panes: [
    { id: 'map', label: 'Map' },
    { id: 'section', label: 'Across the creek' },
    { id: 'along', label: 'Width along the creek' },
    { id: 'table', label: 'Each flow here' },
  ],
  presets: [
    { id: 'all', ...everything },
    { id: 'section', label: 'Section and map', hidden: ['along', 'table'], thumbnail: ['row-span-2', 'row-span-2'] },
  ],
}
export const ACROSS_COLUMNS: TileColumnSpec<AcrossPane>[] = [
  {
    id: 'creek',
    label: 'map and widths',
    min: 340,
    panes: [
      { id: 'map', label: 'map', size: 1.3, min: 200, stackedHeight: 340 },
      { id: 'along', label: 'width along the creek', min: 180, stackedHeight: 300 },
    ],
  },
  {
    id: 'cut',
    label: 'section and flows',
    size: 1.2,
    min: 360,
    panes: [
      { id: 'section', label: 'across the creek', size: 1.5, min: 240, stackedHeight: 380 },
      { id: 'table', label: 'each flow here', min: 140, stackedHeight: 'auto' },
    ],
  },
]

export type DrawPane = 'settings' | 'map' | 'profile'
export const DRAW: TiledWorkspaceConfig<DrawPane, 'all'> = {
  namespace: 'goldflow-draw',
  defaultPreset: 'all',
  panes: [
    { id: 'settings', label: 'The creek to draw' },
    { id: 'map', label: 'Terrain' },
    { id: 'profile', label: 'Levels along it' },
  ],
  presets: [{ id: 'all', ...everything }],
}
export const DRAW_COLUMNS: TileColumnSpec<DrawPane>[] = [
  {
    id: 'settings',
    label: 'the creek to draw',
    size: 0.5,
    min: 300,
    panes: [{ id: 'settings', label: 'the creek to draw', stackedHeight: 'auto' }],
  },
  {
    id: 'terrain',
    label: 'terrain and levels',
    min: 380,
    panes: [
      { id: 'map', label: 'terrain', size: 2, min: 260, stackedHeight: 440 },
      { id: 'profile', label: 'levels along it', min: 160, stackedHeight: 260 },
    ],
  },
]
