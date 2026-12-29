import { compactSelectTriggerClass } from '@/components/ui/select'
import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'
import { cn } from '@/lib/utils'

/** A `StyledSelect` as tall as the fields beside it, for the header and a pane's title bar. */
export const barSelectClass = (width: string) =>
  cn(compactSelectTriggerClass, 'rounded-md border border-input text-foreground', width)

/**
 * The water, weather and streamflow screens: what each tab shows and where, on the road tool's tiled
 * workspace. A `*Row` pane only holds the two panes that share its row (`DashboardRow`), so it is not
 * in the panel checklist.
 */

export type StationsPane =
  | 'map'
  | 'list'
  | 'time'
  | 'season'
  | 'air'
  | 'waterRow'
  | 'chart'
  | 'table'
  | 'comparison'
  | 'weatherRow'
export type StationsView = 'water' | 'weather'

const SHARED_PANES = [
  { id: 'map', label: 'Station map' },
  { id: 'list', label: 'Stations' },
] as const
const VIEW_PANES = {
  water: [
    { id: 'time', label: 'Water temperature over time' },
    { id: 'season', label: 'Seasonality' },
    { id: 'air', label: 'Air vs. water' },
  ],
  weather: [
    { id: 'chart', label: 'Weather observations' },
    { id: 'table', label: 'Readings' },
    { id: 'comparison', label: 'Water comparison' },
  ],
} as const

/**
 * The water and weather tabs are one screen: the station map and the list under it keep their place,
 * size and view, and the charts beside them change with the tab.
 */
export const STATIONS_DASHBOARD: TiledWorkspaceConfig<StationsPane, 'all'> = {
  namespace: 'nechako-stations',
  defaultPreset: 'all',
  panes: [...SHARED_PANES, ...VIEW_PANES.water, ...VIEW_PANES.weather],
  presets: [{ id: 'all', label: 'Everything', hidden: [], thumbnail: ['', 'row-span-2', ''] }],
}

/** The same screen for the layout picker, listing only the panels the tab has. */
export const STATIONS_PICKER: Record<StationsView, typeof STATIONS_DASHBOARD> = {
  water: { ...STATIONS_DASHBOARD, panes: [...SHARED_PANES, ...VIEW_PANES.water] },
  weather: { ...STATIONS_DASHBOARD, panes: [...SHARED_PANES, ...VIEW_PANES.weather] },
}

/** The panes that belong to the other tab. */
export const OTHER_TAB_PANES: Record<StationsView, readonly StationsPane[]> = {
  water: ['chart', 'weatherRow'],
  weather: ['time', 'waterRow'],
}

export const STATIONS_COLUMNS: TileColumnSpec<StationsPane>[] = [
  {
    id: 'station-browser',
    label: 'stations',
    size: 0.85,
    min: 280,
    panes: [
      { id: 'map', label: 'station map', size: 1.3, min: 180, stackedHeight: 380 },
      { id: 'list', label: 'stations', min: 150, stackedHeight: 320 },
    ],
  },
  {
    id: 'station-charts',
    label: 'charts',
    size: 2,
    min: 520,
    panes: [
      { id: 'time', label: 'time series', size: 0.9, min: 190, stackedHeight: 380 },
      { id: 'waterRow', label: 'seasonality and air vs. water', min: 200, stackedHeight: 'auto' },
      { id: 'chart', label: 'observations chart', size: 1.5, min: 220, stackedHeight: 520 },
      { id: 'weatherRow', label: 'readings', min: 150, stackedHeight: 'auto' },
    ],
  },
]

export type FlowPane = 'discharge' | 'temperature'

export const FLOW_DASHBOARD: TiledWorkspaceConfig<FlowPane, 'all'> = {
  namespace: 'streamflow-dashboard',
  defaultPreset: 'all',
  panes: [
    { id: 'discharge', label: 'Daily discharge' },
    { id: 'temperature', label: 'Daily water temperature' },
  ],
  presets: [{ id: 'all', label: 'Everything', hidden: [], thumbnail: ['col-span-2', 'col-span-2'] }],
}

export const FLOW_COLUMNS: TileColumnSpec<FlowPane>[] = [
  {
    id: 'flow-charts',
    label: 'charts',
    panes: [
      { id: 'discharge', label: 'discharge', min: 180, stackedHeight: 360 },
      { id: 'temperature', label: 'water temperature', min: 180, stackedHeight: 360 },
    ],
  },
]
