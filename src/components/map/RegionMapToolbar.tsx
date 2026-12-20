import { MapPin, Maximize } from 'lucide-react'
import { useMap } from '@/components/ui/map'
import { MapTableToolbar } from '@/components/ui/map-toolbar'
import type { ToolbarAction } from '@/components/ui/responsive-toolbar'

/** Shared extents for the provincial monitoring and remediation maps. */
export function RegionMapToolbar({
  table,
  onClear,
  cityZoom,
}: {
  table?: ToolbarAction
  onClear: () => void
  cityZoom: number
}) {
  const { map } = useMap()
  return (
    <MapTableToolbar
      table={table}
      actions={[
        {
          id: 'province',
          label: 'All BC',
          icon: Maximize,
          iconOrder: 2,
          menuOrder: 4,
          onSelect: () => {
            onClear()
            map?.fitBounds(
              [
                [-139.1, 48.2],
                [-114, 60.1],
              ],
              { padding: 45, duration: 700 },
            )
          },
        },
        {
          id: 'city',
          label: 'Prince George',
          icon: MapPin,
          iconOrder: 1,
          menuOrder: 3,
          onSelect: () => {
            onClear()
            map?.flyTo({ center: [-122.75, 53.915], zoom: cityZoom })
          },
        },
      ]}
    />
  )
}
