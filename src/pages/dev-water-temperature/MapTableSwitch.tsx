import { Map as MapIcon, Table2 } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { MapTableController } from '@/components/map/useMapTable'

const OPTIONS = [
  { value: 'map', label: 'Map', icon: MapIcon },
  { value: 'table', label: 'Table', icon: Table2 },
] as const

/** Swaps a station map for the same stations as a full table (a `useMapTable({ fill: true })`). */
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
