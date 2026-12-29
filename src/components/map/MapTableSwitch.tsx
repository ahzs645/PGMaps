import { Map as MapIcon, Table2 } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { MapTableController } from './useMapTable'

const OPTIONS = [
  { value: 'map', label: 'Map', icon: MapIcon },
  { value: 'table', label: 'Table', icon: Table2 },
] as const

/** Swaps a page's map for the same rows as a full table (`useMapTable({ fill: true })`, `docs/shared-ui.md`, Table view). */
export function MapTableSwitch({ table, label }: { table: MapTableController; label: string }) {
  return (
    <SegmentedControl
      label={label}
      size="sm"
      fullWidth={false}
      value={table.activeSource ? 'table' : 'map'}
      onChange={(value) => (value === 'table' ? table.open() : table.close())}
      options={OPTIONS}
    />
  )
}
