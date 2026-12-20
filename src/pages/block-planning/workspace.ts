import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

export type PlanningPane = 'map' | 'trend' | 'table' | 'stand'
export type PlanningPreset = 'map-trend' | 'map-stand' | 'map' | 'all' | 'results'

export const PLANNING_WORKSPACE: TiledWorkspaceConfig<PlanningPane, PlanningPreset> = {
  namespace: 'block-planning',
  defaultPreset: 'map-trend',
  panes: [
    { id: 'map', label: 'Map' },
    { id: 'trend', label: 'Patch classes over time' },
    { id: 'table', label: 'Periods and schedules' },
    { id: 'stand', label: 'Stand dynamics', optIn: true },
  ],
  presets: [
    {
      id: 'map-trend',
      label: 'Map · classes over time',
      hidden: ['table', 'stand'],
      thumbnail: ['row-span-2', 'row-span-2'],
    },
    {
      id: 'map-stand',
      label: 'Map · stand dynamics',
      hidden: ['trend', 'table'],
      thumbnail: ['row-span-2', 'row-span-2'],
    },
    { id: 'all', label: 'Map · classes · table', hidden: ['stand'], thumbnail: ['row-span-2', '', ''] },
    { id: 'map', label: 'Map only', hidden: ['trend', 'table', 'stand'], thumbnail: ['col-span-2 row-span-2'] },
    { id: 'results', label: 'Classes · table', hidden: ['map', 'stand'], thumbnail: ['row-span-2', 'row-span-2'] },
  ],
}

/** Map | (stand / classes over time / table): one tree in every preset, so the map stays mounted. */
export const PLANNING_COLUMNS: TileColumnSpec<PlanningPane>[] = [
  { id: 'map-column', label: 'map', size: 1.2, min: 280, panes: [{ id: 'map', label: 'map', min: 220 }] },
  {
    id: 'results-column',
    label: 'results column',
    size: 1,
    min: 320,
    panes: [
      { id: 'stand', label: 'stand dynamics', size: 1.6, min: 220 },
      { id: 'trend', label: 'patch classes over time', size: 1.4, min: 220 },
      { id: 'table', label: 'periods and schedules', size: 1, min: 140 },
    ],
  },
]
