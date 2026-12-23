import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

/** The Wells view: the map and the table share the window until a well's record takes the wider side. */

export type WellsPane = 'map' | 'table' | 'record'
export type WellsPreset = 'both' | 'map' | 'table'

export const BCER_WELLS: TiledWorkspaceConfig<WellsPane, WellsPreset> = {
  namespace: 'bcer-wells',
  defaultPreset: 'both',
  // The record is not in the list: it opens with a well and closes with its own button.
  panes: [
    { id: 'map', label: 'Map' },
    { id: 'table', label: 'Well table' },
  ],
  presets: [
    { id: 'both', label: 'Map and table', hidden: [], thumbnail: ['row-span-2', 'row-span-2'] },
    { id: 'map', label: 'Map', hidden: ['table'], thumbnail: ['col-span-2 row-span-2'] },
    { id: 'table', label: 'Table', hidden: ['map'], thumbnail: ['col-span-2 row-span-2'] },
  ],
}

const browse = {
  id: 'bcer-browse',
  label: 'map and table',
  panes: [
    { id: 'map', label: 'map', min: 180, stackedHeight: 340 },
    { id: 'table', label: 'well table', min: 160, stackedHeight: 440 },
  ],
} satisfies TileColumnSpec<WellsPane>

const record = {
  id: 'bcer-record',
  label: 'well record',
  min: 480,
  size: 1.4,
  panes: [{ id: 'record', label: 'well record', stackedHeight: 'auto' }],
} satisfies TileColumnSpec<WellsPane>

/** No well chosen: the map and the table side by side. */
export const BCER_WELLS_COLUMNS: TileColumnSpec<WellsPane>[] = [{ ...browse, min: 320, direction: 'row' }, record]

/** A well chosen: the map over the table, beside the record. */
export const BCER_WELL_RECORD_COLUMNS: TileColumnSpec<WellsPane>[] = [{ ...browse, min: 320 }, record]
