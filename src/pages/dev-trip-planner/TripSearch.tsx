import { useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { SearchPalette } from '@/components/ui/search-palette'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { NOT_OPEN, searchLayers } from './catalogue'
import { ItemRow, itemId, LayerPreview, type CatalogueItem } from './LayerInfo'
import type { TripBasemapId } from './basemaps'
import type { PlaceRecord } from './loaders'
import { searchKinds } from './places'

export type CatalogueTab = 'layers' | 'places'
export const CATALOGUE_TABS = [
  { value: 'layers', label: 'Layers' },
  { value: 'places', label: 'Places' },
] as const

/** The rows a tab holds for a search. A search with nothing on its own tab is answered from the other. */
export function catalogueItems(tab: CatalogueTab, query: string): CatalogueItem[] {
  const layers = () => searchLayers(query).map((layer): CatalogueItem => ({ type: 'layer', layer }))
  const places = () => searchKinds(query).map((kind): CatalogueItem => ({ type: 'place', kind }))
  const [own, other] = tab === 'layers' ? [layers, places] : [places, layers]
  const found = own()
  return found.length || !query.trim() ? found : other()
}

export function TripSearch({
  open,
  onOpenChange,
  isOn,
  onToggle,
  counts,
  basemap,
  dark,
  pins,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  isOn: (item: CatalogueItem) => boolean
  onToggle: (item: CatalogueItem) => void
  counts: ReadonlyMap<string, string>
  basemap: TripBasemapId
  dark: boolean
  pins: readonly PlaceRecord[]
}) {
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<CatalogueTab>('layers')
  const items = useMemo(() => catalogueItems(tab, query), [tab, query])
  return (
    <SearchPalette<CatalogueItem>
      open={open}
      onOpenChange={onOpenChange}
      title="Search layers and places"
      description="Find a data layer or a kind of place, see what it looks like, and put it on the map."
      query={query}
      onQueryChange={setQuery}
      placeholder="Search layers and places…"
      inputLabel="Search layers and places"
      items={items}
      onPick={onToggle}
      getKey={itemId}
      getGroup={(item) =>
        item.type === 'layer' ? (item.layer.group === 'Weather' ? 'Weather' : 'Around the road') : 'Places'
      }
      combobox={{ resetKey: `${tab}:${query}`, activateOnHover: true }}
      renderOption={(item) => (
        <>
          <ItemRow item={item} count={item.type === 'place' ? counts.get(item.kind.id) : undefined} />
          {isOn(item) && (
            <>
              <Check className="size-4 shrink-0" aria-hidden="true" />
              <span className="sr-only">On the map</span>
            </>
          )}
        </>
      )}
      pickHint="Show or hide"
      empty={<>Nothing by that name. {NOT_OPEN}</>}
      countLabel={(count) => `${count} ${tab === 'layers' ? 'layers' : 'kinds of place'}`}
      toolbar={
        <div className="px-3 pt-3">
          <SegmentedControl label="What to search" value={tab} onChange={setTab} options={CATALOGUE_TABS} size="sm" />
        </div>
      }
      aside={(item) =>
        item && <LayerPreview item={item} basemap={basemap} dark={dark} pins={pins} mapClassName="h-80" />
      }
    />
  )
}
