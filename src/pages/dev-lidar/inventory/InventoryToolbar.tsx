import type { ReactNode } from 'react'
import { Table2 } from 'lucide-react'
import type { MapTableController } from '@/components/map/useMapTable'
import { ResponsiveToolbar, type ToolbarAction } from '@/components/ui/responsive-toolbar'

/** The site menu floats over the top of the pane on phones. Keep the table first when available. */
export function InventoryToolbar({
  table,
  actions,
  status,
}: {
  table?: MapTableController
  actions: (ToolbarAction | false | null | undefined)[]
  status?: ReactNode
}) {
  return (
    <div
      data-map-chrome=""
      className="pgmaps-toolbar-inset shrink-0 border-b bg-background pb-2 pt-[max(0.5rem,var(--map-mobile-toolbar-height,0px))]"
    >
      <ResponsiveToolbar
        label="Inventory actions"
        moreLabel="More inventory actions"
        actions={[
          table?.button
            ? {
                id: 'table',
                label: 'Table',
                ariaLabel: 'Open table',
                icon: Table2,
                iconOrder: 1,
                menuOrder: 20,
                onSelect: () => table.open(),
              }
            : null,
          ...actions,
        ]}
        status={status}
      />
    </div>
  )
}
