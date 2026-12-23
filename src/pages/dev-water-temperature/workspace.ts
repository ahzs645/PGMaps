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

export type WaterPane = 'stations' | 'time' | 'season' | 'air' | 'waterRow'

export const WATER_DASHBOARD: TiledWorkspaceConfig<WaterPane, 'all'> = {
  namespace: 'water-dashboard',
  defaultPreset: 'all',
  panes: [
    { id: 'stations', label: 'Stations' },
    { id: 'time', label: 'Water temperature over time' },
    { id: 'season', label: 'Seasonality' },
    { id: 'air', label: 'Air vs. water' },
  ],
  presets: [{ id: 'all', label: 'Everything', hidden: [], thumbnail: ['row-span-2', '', ''] }],
}

export const WATER_COLUMNS: TileColumnSpec<WaterPane>[] = [
  {
    id: 'water-browser',
    label: 'stations',
    size: 0.85,
    min: 280,
    panes: [{ id: 'stations', label: 'stations', stackedHeight: 640 }],
  },
  {
    id: 'water-charts',
    label: 'charts',
    size: 2,
    min: 520,
    panes: [
      { id: 'time', label: 'time series', size: 0.9, min: 190, stackedHeight: 380 },
      { id: 'waterRow', label: 'seasonality and air vs. water', min: 200, stackedHeight: 'auto' },
    ],
  },
]

export type WeatherPane = 'map' | 'list' | 'chart' | 'table' | 'comparison' | 'weatherRow'

export const WEATHER_DASHBOARD: TiledWorkspaceConfig<WeatherPane, 'all'> = {
  namespace: 'weather-dashboard',
  defaultPreset: 'all',
  panes: [
    { id: 'map', label: 'Station map' },
    { id: 'list', label: 'Station list' },
    { id: 'chart', label: 'Weather observations' },
    { id: 'table', label: 'Readings' },
    { id: 'comparison', label: 'Water comparison' },
  ],
  presets: [{ id: 'all', label: 'Everything', hidden: [], thumbnail: ['', '', '', ''] }],
}

export const WEATHER_COLUMNS: TileColumnSpec<WeatherPane>[] = [
  {
    id: 'weather-browser',
    label: 'stations',
    size: 0.85,
    min: 280,
    panes: [
      { id: 'map', label: 'station map', size: 1.2, min: 180, stackedHeight: 340 },
      { id: 'list', label: 'station list', min: 150, stackedHeight: 320 },
    ],
  },
  {
    id: 'weather-readings',
    label: 'observations',
    size: 2,
    min: 520,
    panes: [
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
