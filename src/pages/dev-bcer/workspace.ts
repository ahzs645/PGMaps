import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

/** The BCER explorer's screens: what each view shows and where, on the road tool's tiled workspace. */

export type DashboardPane = 'daily' | 'monthly' | 'year' | 'explorer' | 'fiscal' | 'areas' | 'formations' | 'wells'
export type DashboardPreset = 'all' | 'production' | 'wells'

export const BCER_DASHBOARD: TiledWorkspaceConfig<DashboardPane, DashboardPreset> = {
  namespace: 'bcer-dashboard',
  defaultPreset: 'all',
  panes: [
    { id: 'daily', label: 'Average daily gas' },
    { id: 'monthly', label: 'Monthly gas' },
    { id: 'year', label: 'Gas by production year' },
    { id: 'explorer', label: 'Production explorer' },
    { id: 'fiscal', label: 'Gas by fiscal year' },
    { id: 'areas', label: 'Top areas' },
    { id: 'formations', label: 'Top formations and orientation' },
    { id: 'wells', label: 'Well lists' },
  ],
  presets: [
    { id: 'all', label: 'Everything', hidden: [], thumbnail: ['', '', '', ''] },
    {
      id: 'production',
      label: 'Production',
      hidden: ['areas', 'formations', 'wells'],
      thumbnail: ['', '', 'col-span-2'],
    },
    {
      id: 'wells',
      label: 'Wells and areas',
      hidden: ['daily', 'monthly', 'year', 'explorer', 'fiscal'],
      thumbnail: ['row-span-2', '', ''],
    },
  ],
}

export const BCER_DASHBOARD_COLUMNS: TileColumnSpec<DashboardPane>[] = [
  {
    id: 'bcer-gas',
    label: 'gas charts',
    min: 280,
    panes: [
      { id: 'daily', label: 'average daily gas', min: 150, stackedHeight: 280 },
      { id: 'monthly', label: 'monthly gas', min: 150, stackedHeight: 280 },
      { id: 'year', label: 'production years', min: 150, stackedHeight: 280 },
    ],
  },
  {
    id: 'bcer-explore',
    label: 'production explorer',
    min: 300,
    size: 1.1,
    panes: [
      { id: 'explorer', label: 'production explorer', size: 1.3, min: 220, stackedHeight: 400 },
      { id: 'fiscal', label: 'fiscal years', min: 150, stackedHeight: 280 },
    ],
  },
  {
    id: 'bcer-ranks',
    label: 'rankings',
    min: 300,
    panes: [
      { id: 'areas', label: 'top areas', min: 150, stackedHeight: 320 },
      { id: 'formations', label: 'top formations', min: 150, stackedHeight: 320 },
      { id: 'wells', label: 'well lists', min: 150, stackedHeight: 360 },
    ],
  },
]
