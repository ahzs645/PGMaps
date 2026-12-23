import { useMemo, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { MapSidebarShell, SearchInput } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/utils'
import type { TripBasemapId } from './basemaps'
import { NOT_OPEN } from './catalogue'
import { ItemRow, itemId, LayerPreview, type CatalogueItem } from './LayerInfo'
import type { PlaceRecord } from './loaders'
import { CATALOGUE_TABS, catalogueItems, type CatalogueTab } from './TripSearch'

const CARD_WIDTH = 320
const CARD_HEIGHT = 460

/** The catalogue beside the map: a row turns its layer on or off, and says what it is when pointed at. */
export function LayersPanel({
  isOn,
  onToggle,
  onClear,
  counts,
  basemap,
  dark,
  pins,
  onClose,
}: {
  isOn: (item: CatalogueItem) => boolean
  onToggle: (item: CatalogueItem) => void
  onClear: () => void
  counts: ReadonlyMap<string, string>
  basemap: TripBasemapId
  dark: boolean
  pins: readonly PlaceRecord[]
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<CatalogueTab>('layers')
  const [hover, setHover] = useState<{ item: CatalogueItem; top: number; right: number } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const items = useMemo(() => catalogueItems(tab, query), [tab, query])
  const on = items.some(isOn)

  const point = (item: CatalogueItem, row: HTMLElement) => {
    clearTimeout(timer.current)
    // Fingers have no hover, and a card beside a panel this wide needs the room.
    if (!window.matchMedia('(hover: hover) and (min-width: 720px)').matches) return
    timer.current = setTimeout(
      () => {
        const box = row.getBoundingClientRect()
        const panel = row.closest('[data-layers-panel]')!.getBoundingClientRect()
        setHover({
          item,
          top: Math.max(12, Math.min(box.top - 60, window.innerHeight - CARD_HEIGHT - 12)),
          right: window.innerWidth - panel.left + 10,
        })
      },
      hover ? 40 : 260,
    )
  }
  const leave = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setHover(null), 120)
  }

  const firstWeather = items.findIndex((item) => item.type === 'layer' && item.layer.group === 'Weather')
  return (
    <MapSidebarShell
      data-layers-panel=""
      className="border-l border-r-0"
      title="Layers"
      actions={
        <Button size="icon" variant="ghost" aria-label="Close layers" onClick={onClose}>
          <X />
        </Button>
      }
      metadata={
        <div className="space-y-2 border-b border-border px-3 py-3">
          <SearchInput
            icon
            value={query}
            placeholder="Search layers and places"
            aria-label="Search layers and places"
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery('')}
          />
          <SegmentedControl label="What to list" value={tab} onChange={setTab} options={CATALOGUE_TABS} size="sm" />
        </div>
      }
    >
      <ul className="p-2" onPointerLeave={leave}>
        {items.map((item, i) => {
          const lit = isOn(item)
          return (
            <li key={itemId(item)}>
              {i === firstWeather && (
                <h3 className="px-3 pb-1 pt-3 text-xs font-semibold text-muted-foreground">Weather</h3>
              )}
              <button
                type="button"
                aria-pressed={lit}
                onClick={() => onToggle(item)}
                onPointerEnter={(event) => point(item, event.currentTarget)}
                onFocus={(event) => {
                  if (event.currentTarget.matches(':focus-visible')) point(item, event.currentTarget)
                }}
                onBlur={leave}
                className={cn(
                  'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11',
                  lit && 'bg-secondary font-medium',
                )}
              >
                <ItemRow item={item} count={item.type === 'place' ? counts.get(item.kind.id) : undefined} />
                <Check className={cn('size-4 shrink-0', !lit && 'invisible')} aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
      {!items.length && (
        <p role="status" className="px-5 py-6 text-center text-sm text-muted-foreground">
          Nothing by that name.
        </p>
      )}
      <div className="space-y-3 px-5 pb-6 pt-2 text-xs text-muted-foreground">
        {on && (
          <Button size="sm" variant="outline" className="w-full" onClick={onClear}>
            Turn them all off
          </Button>
        )}
        <p>{NOT_OPEN}</p>
      </div>
      {hover &&
        createPortal(
          <div
            role="tooltip"
            className="pointer-events-none fixed z-50 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl"
            style={{ top: hover.top, right: hover.right, width: CARD_WIDTH, maxHeight: CARD_HEIGHT }}
          >
            <LayerPreview item={hover.item} basemap={basemap} dark={dark} pins={pins} mapClassName="h-44" />
          </div>,
          document.body,
        )}
    </MapSidebarShell>
  )
}
