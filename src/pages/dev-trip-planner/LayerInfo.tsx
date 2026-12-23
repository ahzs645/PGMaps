import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { KeySwatch } from '@pgmaps/geo-toolkit/ui/key-swatch'
import { Map, useMap } from '@/components/ui/map'
import { cn } from '@/lib/utils'
import { tripBasemap, type TripBasemapId } from './basemaps'
import type { TripLayer } from './catalogue'
import type { PlaceRecord } from './loaders'
import type { PlaceKind } from './places'
import { CatalogueLayer, LabelsOnTop, useLayerHours } from './TripMapLayers'
import { PlacesLayer } from './TripPlaces'

export type CatalogueItem = { type: 'layer'; layer: TripLayer } | { type: 'place'; kind: PlaceKind }
export const itemId = (item: CatalogueItem) => (item.type === 'layer' ? item.layer.id : `place-${item.kind.id}`)

export function ItemIcon({ item, className }: { item: CatalogueItem; className?: string }) {
  if (item.type === 'layer') {
    const Icon = item.layer.icon
    return <Icon className={cn('size-4 shrink-0', className)} aria-hidden="true" />
  }
  const Icon = item.kind.icon
  return (
    <span
      className={cn('flex size-6 shrink-0 items-center justify-center rounded-full text-white', className)}
      style={{ background: item.kind.color }}
      aria-hidden="true"
    >
      <Icon className="size-3.5" />
    </span>
  )
}

/** One catalogue row's insides: icon, name, and the layer's key or the places in view. */
export function ItemRow({ item, count, showKey = true }: { item: CatalogueItem; count?: string; showKey?: boolean }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3">
      <ItemIcon item={item} />
      <span className="min-w-0 flex-1 truncate">{item.type === 'layer' ? item.layer.label : item.kind.label}</span>
      {item.type === 'layer'
        ? showKey && <KeySwatch {...item.layer.key} />
        : count && <span className="text-xs tabular-nums text-muted-foreground">{count}</span>}
    </span>
  )
}

const WORLD_VIEW = { center: [-122.5, 53.5] as [number, number], zoom: 5 }

function PreviewView({ item }: { item: CatalogueItem }) {
  const { map, isLoaded } = useMap()
  const { at, zoom } = item.type === 'layer' ? item.layer.preview : item.kind.preview
  useEffect(() => {
    // The picture is a third of a screen wide: a little further out shows the same country.
    if (map && isLoaded) map.jumpTo({ center: [...at] as [number, number], zoom: zoom - 0.6 })
  }, [map, isLoaded, at, zoom])
  return null
}

/**
 * A live picture of a layer or a kind of place at a spot where there is something to see. One small map
 * serves every row, so moving down the list changes what it draws and nothing is built again.
 */
function PreviewMap({
  item,
  basemap,
  dark,
  pins,
}: {
  item: CatalogueItem
  basemap: TripBasemapId
  dark: boolean
  pins: readonly PlaceRecord[]
}) {
  const layer = item.type === 'layer' ? item.layer : undefined
  const hours = useLayerHours(layer, null)
  const styles = useMemo(
    () => ({ light: tripBasemap(basemap, 'light'), dark: tripBasemap(basemap, 'dark') }),
    [basemap],
  )
  return (
    <Map
      essentials={false}
      controls={null}
      styles={styles}
      center={WORLD_VIEW.center}
      zoom={WORLD_VIEW.zoom}
      interactive={false}
      attributionControl={false}
      loader="spinner"
    >
      <PreviewView item={item} />
      {layer && <CatalogueLayer key={layer.id} layer={layer} hours={hours} choice={layer.choice?.initial ?? ''} />}
      {item.type === 'place' && <PlacesLayer key={item.kind.id} kind={item.kind} pins={pins} dark={dark} />}
      <LabelsOnTop />
    </Map>
  )
}

/** A pointer running down the list settles before the picture changes. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex gap-3 py-1">
    <dt className="w-16 shrink-0 text-muted-foreground">{label}</dt>
    <dd className="min-w-0 flex-1">{children}</dd>
  </div>
)

/** What a layer is before it is turned on: a picture, its key, what it shows and who publishes it. */
export function LayerPreview({
  item,
  basemap,
  dark,
  pins,
  mapClassName = 'h-52',
}: {
  item: CatalogueItem
  basemap: TripBasemapId
  dark: boolean
  pins: readonly PlaceRecord[]
  mapClassName?: string
}) {
  const settled = useSettled(item, 140)
  const about = item.type === 'layer' ? item.layer : item.kind
  return (
    <div className="flex min-h-0 flex-col text-sm" data-testid="layer-preview">
      <div className={cn('relative shrink-0 overflow-hidden bg-muted', mapClassName)} aria-hidden="true" inert>
        <PreviewMap item={settled} basemap={basemap} dark={dark} pins={pins} />
      </div>
      <div className="min-h-0 space-y-3 overflow-y-auto p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <ItemIcon item={item} />
          <h3 className="flex-1 text-base font-semibold">{about.label}</h3>
          {item.type === 'layer' && (
            <KeySwatch
              {...item.layer.key}
              low={item.layer.low}
              high={item.layer.high}
              className="text-xs text-muted-foreground"
              barClassName="w-16"
            />
          )}
        </div>
        <p className="text-muted-foreground">{about.description}</p>
        <dl className="border-t border-border pt-2 text-xs">
          <Fact label="Shows">{about.shows}</Fact>
          <Fact label="Pictured">{about.preview.place}</Fact>
          <Fact label="Source">{about.source}</Fact>
          <Fact label="Updated">{about.updated}</Fact>
        </dl>
      </div>
    </div>
  )
}
