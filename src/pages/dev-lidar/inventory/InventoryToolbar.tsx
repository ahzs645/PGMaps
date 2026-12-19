import type { ReactNode } from 'react'

/** Shared row above the inventory maps. The site menu floats over the top of the pane on phones. */
export function InventoryToolbar({ children }: { children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label="Inventory actions"
      data-map-chrome=""
      className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-background p-2 pt-[max(0.5rem,var(--map-mobile-toolbar-height,0px))] text-xs"
    >
      {children}
    </div>
  )
}
