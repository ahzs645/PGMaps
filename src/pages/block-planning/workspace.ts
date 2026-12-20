import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

export type PlanningPane = 'map' | 'trend' | 'table' | 'stand'
export type PlanningPreset = 'map-trend' | 'map-stand' | 'map' | 'all' | 'results' | 'graphs' | 'tables'

export const STAND_VIEWS = [
  { value: 'overview', label: 'Stand dynamics' },
  { value: 'graph', label: 'Graph only', selectedLabel: 'Stand graph' },
  { value: 'tables', label: 'Tables only', selectedLabel: 'Stand tables' },
  { value: 'growth', label: 'Growth by year', group: 'Individual tables' },
  { value: 'timing', label: 'Treatment timing', group: 'Individual tables' },
  { value: 'activities', label: 'Activities', group: 'Individual tables' },
  { value: 'history', label: 'Stand history', group: 'Individual tables' },
] as const
export type StandView = (typeof STAND_VIEWS)[number]['value']

/** Only these presets promise a particular stand view. Other layouts remember the user's choice. */
export const presetStandView = (preset: PlanningPreset): StandView | undefined =>
  preset === 'graphs' ? 'graph' : preset === 'tables' ? 'tables' : undefined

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
    { id: 'graphs', label: 'Graphs only', hidden: ['map', 'table'], thumbnail: ['row-span-2', 'row-span-2'] },
    { id: 'tables', label: 'Tables only', hidden: ['map', 'trend'], thumbnail: ['row-span-2', 'row-span-2'] },
  ],
}

/** Keep the map in its own stable slot. With it hidden, put the stand beside the landscape results. */
export function planningColumns(besideResults: boolean): TileColumnSpec<PlanningPane>[] {
  const stand = { id: 'stand', label: 'stand dynamics', size: 1.6, min: 220 } as const
  return [
    {
      id: 'map-column',
      label: besideResults ? 'stand dynamics' : 'map',
      size: besideResults ? 1 : 1.2,
      min: besideResults ? 320 : 280,
      panes: [{ id: 'map', label: 'map', min: 220 }, ...(besideResults ? [stand] : [])],
    },
    {
      id: 'results-column',
      label: 'results column',
      size: 1,
      min: 320,
      panes: [
        ...(besideResults ? [] : [stand]),
        { id: 'trend', label: 'patch classes over time', size: 1.4, min: 220 },
        { id: 'table', label: 'periods and schedules', size: 1, min: 140 },
      ],
    },
  ]
}
