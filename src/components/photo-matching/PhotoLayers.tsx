/**
 * The layers drawn over a photo, as a list that opens from a button on the photo's corner. What the layers are is the
 * place's: it makes a row of each with `photoLayerItem`. The list is the shared `LayerList`.
 */
import type { ReactNode } from 'react'
import { Layers } from 'lucide-react'

import { Button } from '@/components/ui/button'
import type { LayerListItem } from '@/components/ui/layer-list'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SheetSymbolSwatch } from '@/components/ui/sheet-symbol-swatch'
import type { SheetSymbol } from '@/lib/mapSheet/symbols'

/**
 * A window as large as the screen lets it be, for one photo: visual quality's own photos and the campus's beside the
 * model. The height is an `sm:` class because only the toolkit's own build writes `workspace-*` rules: one written here
 * draws nothing. `workspace-sm:max-w-none` is here for the merge alone, which drops the dialog's own width for it.
 */
export const PHOTO_WINDOW_CLASS = 'sm:h-[92dvh] workspace-sm:max-w-none'

/** One layer's row: the symbol it draws with, where it comes from behind an (i), and what it says of itself. */
export function photoLayerItem({
  symbol,
  source,
  ...item
}: Pick<LayerListItem, 'id' | 'label' | 'status' | 'unavailable'> & {
  symbol?: SheetSymbol
  source: ReactNode
}): LayerListItem {
  return { ...item, swatch: symbol && <SheetSymbolSwatch symbol={symbol} />, help: source }
}

/**
 * On the picture's corner, as a map keeps its layers: the list opens over the photo and scrolls inside what the window
 * has room for, so the photo stays where it is while layers go on and off.
 */
export function PhotoLayersButton({
  on,
  testId,
  children,
}: {
  /** How many are on. */
  on: number
  testId?: string
  children: ReactNode
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="xs"
          touchSize="default"
          className="absolute right-2 top-2 z-10 bg-background/90 shadow-sm backdrop-blur"
          aria-label={`Layers on the photo, ${on} on`}
          data-testid={testId}
        >
          <Layers aria-hidden />
          Layers
          <span className="tabular-nums text-muted-foreground">{on}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Layers on the photo"
        className="max-h-[min(70dvh,var(--radix-popover-content-available-height))] w-[340px] max-w-[calc(100vw-16px)] overflow-y-auto p-0"
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}
