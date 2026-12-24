import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

/** The explorer's panes. The last three are one hole's and its report's, and open with a hole. */
export type Pane = 'map' | 'table' | 'underground' | 'log' | 'charts'
type Preset = 'hole' | 'charts' | 'all' | 'record' | 'browse'

const BROWSE_PANES: readonly Pane[] = ['map', 'table']
const HOLE_PANES: readonly Pane[] = ['underground', 'log', 'charts']

export const WORKSPACE: TiledWorkspaceConfig<Pane, Preset> = {
  namespace: 'drillhole-explorer',
  defaultPreset: 'hole',
  panes: [
    { id: 'map', label: 'Map' },
    { id: 'table', label: 'Table' },
    { id: 'underground', label: '3D view' },
    { id: 'log', label: 'Log by depth' },
    { id: 'charts', label: 'Report charts' },
  ],
  presets: [
    { id: 'hole', label: 'Map, 3D and log', hidden: ['charts'], thumbnail: ['row-span-2', 'row-span-2'] },
    { id: 'charts', label: 'Map, 3D and charts', hidden: ['log'], thumbnail: ['row-span-2', '', ''] },
    { id: 'all', label: 'Everything', hidden: [], thumbnail: ['', '', '', ''] },
    { id: 'record', label: 'Hole only', hidden: ['map', 'table'], thumbnail: ['col-span-2', '', ''] },
    {
      id: 'browse',
      label: 'Map and table',
      hidden: ['underground', 'log', 'charts'],
      thumbnail: ['col-span-2', 'col-span-2'],
    },
  ],
}

const BROWSE = {
  id: 'browse',
  label: 'map and table',
  min: 300,
  panes: [
    { id: 'map', label: 'map', min: 180, size: 1.3, stackedHeight: 340 },
    { id: 'table', label: 'table', min: 160, stackedHeight: 440 },
  ],
} satisfies TileColumnSpec<Pane>
const UNDERGROUND = {
  id: 'underground',
  label: '3D view',
  min: 380,
  size: 1.1,
  panes: [{ id: 'underground', label: '3D view', stackedHeight: 520 }],
} satisfies TileColumnSpec<Pane>
const READINGS = {
  id: 'readings',
  label: 'log and charts',
  min: 320,
  size: 0.9,
  panes: [
    { id: 'log', label: 'log by depth', min: 220, stackedHeight: 'auto' },
    { id: 'charts', label: 'report charts', min: 200, stackedHeight: 'auto' },
  ],
} satisfies TileColumnSpec<Pane>

/**
 * What a layout comes to for what is open. With no hole, its panes wait, and a layout of only those
 * still needs the map and table to choose one from. Sizes are stored apart for each arrangement.
 */
export function arrange(hidden: readonly Pane[], hasHole: boolean, wide: boolean) {
  const browsing = BROWSE_PANES.some((pane) => !hidden.includes(pane))
  if (!hasHole)
    return {
      hidden: [...(browsing ? hidden : hidden.filter((pane) => !BROWSE_PANES.includes(pane))), ...HOLE_PANES],
      columns: [{ ...BROWSE, direction: 'row' }, UNDERGROUND, READINGS] as TileColumnSpec<Pane>[],
      suffix: '',
    }
  const reading = HOLE_PANES.some((pane) => !hidden.includes(pane))
  const browse: TileColumnSpec<Pane> = reading ? BROWSE : { ...BROWSE, direction: 'row' }
  const readings: TileColumnSpec<Pane> = browsing ? READINGS : { ...READINGS, direction: 'row', size: 1.6 }
  return {
    hidden: [...hidden],
    // Stacked on a phone, the hole someone just chose comes before the list they chose it from.
    columns: wide ? [browse, UNDERGROUND, readings] : [UNDERGROUND, readings, browse],
    suffix: !reading ? '' : browsing ? ':hole' : ':record',
  }
}
