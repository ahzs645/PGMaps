/**
 * The gallery layers on a map: each shown or hidden, in which style and how opaque, its legend, moved
 * up or down or taken off; *What's here* reads every shown layer under a click. The parts
 * (`GalleryLayerSettings`, `GalleryIdentifyControl`) are what a map's own Layers list shows under a
 * gallery row (the road designer's); `LayerGalleryPanel` is the card for a map without such a list.
 */
import { tileStyle, tileValues } from '@/lib/layerGallery/tileChoices'
import { useContext, useEffect, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Eye,
  EyeOff,
  Layers3,
  Loader2,
  Plus,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MapContext } from '@/components/ui/map'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { Slider } from '@/components/ui/slider'
import { StyledSelect } from '@/components/ui/styled-select'
import type { LegendSwatch } from '@/lib/layerGallery/wms'
import { cn } from '@/lib/utils'
import { useGalleryLegend } from './useGalleryLegend'
import type { GalleryIdentify, IdentifyResult } from './useGalleryIdentify'
import type { GalleryEntry, LayerGalleryState } from './useLayerGallery'

function Swatch({ swatch }: { swatch: LegendSwatch }) {
  const box = 'inline-block size-3 shrink-0 rounded-sm'
  switch (swatch.kind) {
    case 'area':
      return (
        <span
          aria-hidden="true"
          className={box}
          style={{
            background: swatch.hatch
              ? `repeating-linear-gradient(135deg, ${swatch.fill} 0 1.5px, transparent 1.5px 4px)`
              : swatch.fill,
            border: `1px solid ${swatch.stroke ?? swatch.fill}`,
          }}
        />
      )
    case 'outline':
      return <span aria-hidden="true" className={box} style={{ border: `1.5px solid ${swatch.stroke}` }} />
    case 'line':
      return (
        <span aria-hidden="true" className="inline-flex h-3 w-3 shrink-0 items-center">
          <span className="block w-full" style={{ height: swatch.width, background: swatch.stroke }} />
        </span>
      )
    case 'point':
      return (
        <span
          aria-hidden="true"
          className="inline-block size-2.5 shrink-0 rounded-full"
          style={{ background: swatch.fill ?? 'transparent', border: `1px solid ${swatch.stroke ?? swatch.fill}` }}
        />
      )
    case 'image':
      return <img alt="" src={swatch.url} className="size-3.5 shrink-0 object-contain" />
  }
}

function Legend({ entry }: { entry: GalleryEntry }) {
  const legend = useGalleryLegend(entry.layer, entry.choice.style, true)
  if (legend.state === 'loading') return <p className="text-muted-foreground">Reading the legend…</p>
  if (legend.state === 'error') return <p className="text-muted-foreground">{legend.message}</p>
  return (
    <ul className="space-y-0.5" aria-label={`${entry.layer.label} legend`}>
      {legend.rows.map((row, i) => (
        <li key={i} className="flex items-center gap-1.5">
          <Swatch swatch={row.swatch} />
          <span className="min-w-0 truncate" title={row.label}>
            {row.label}
          </span>
        </li>
      ))}
      {legend.more > 0 && <li className="text-muted-foreground">and {legend.more} more</li>}
    </ul>
  )
}

/** Where a shown layer is not drawn yet: it starts nearer in than the map's zoom. */
export function galleryDrawnFrom(entry: GalleryEntry, zoom: number): number | null {
  const minZoom = entry.layer.access.kind === 'categorical-blocks' ? 0 : entry.layer.access.minZoom
  return entry.choice.visible && zoom < minZoom ? minZoom : null
}

/** A gallery layer's own settings, under its row: style, opacity, legend, caution, order, its page and credit. */
export function GalleryLayerSettings({
  entry,
  index,
  count,
  gallery,
}: {
  entry: GalleryEntry
  index: number
  count: number
  gallery: LayerGalleryState
}) {
  const { choice, layer } = entry
  const access = layer.access
  const styles = access.kind === 'tiles' ? [] : access.styles
  return (
    <div className="space-y-2 py-1 text-xs" data-testid={`gallery-settings-${layer.id}`}>
      {access.kind === 'tiles' &&
        access.choices.map((tileChoice) => (
          <label key={tileChoice.id} className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-muted-foreground">{tileChoice.label}</span>
            <StyledSelect
              aria-label={`${layer.label} ${tileChoice.label.toLowerCase()}`}
              value={tileValues(access, choice.style)[tileChoice.id]}
              onValueChange={(value) =>
                gallery.update(layer.id, {
                  style: tileStyle(access, { ...tileValues(access, choice.style), [tileChoice.id]: value }),
                })
              }
              options={tileChoice.options.map((o) => ({ value: o.id, label: o.label }))}
              className="h-7 min-w-0 flex-1 py-0 md:text-xs"
            />
          </label>
        ))}
      {styles.length > 1 && (
        <StyledSelect
          aria-label={`${layer.label} style`}
          value={choice.style}
          onValueChange={(style) => gallery.update(layer.id, { style })}
          options={styles.map((s) => ({ value: s.id, label: s.label }))}
          className="h-7 w-full py-0 md:text-xs"
        />
      )}
      <label className="flex items-center gap-2">
        <span className="shrink-0 text-muted-foreground">Opacity</span>
        <Slider
          aria-label={`${layer.label} opacity`}
          min={5}
          max={100}
          step={5}
          value={[Math.round(choice.opacity * 100)]}
          onValueChange={([value]) => gallery.update(layer.id, { opacity: value / 100 })}
        />
        <span className="w-8 shrink-0 text-right tabular-nums">{Math.round(choice.opacity * 100)}%</span>
      </label>
      <Legend entry={entry} />
      {layer.caution && <p className="text-muted-foreground">{layer.caution}</p>}
      <div className="flex items-center gap-1">
        <Button
          size="2xs"
          variant="ghost"
          disabled={index === 0}
          onClick={() => gallery.move(layer.id, -1)}
          aria-label={`Draw ${layer.label} higher`}
        >
          <ArrowUp aria-hidden="true" /> Up
        </Button>
        <Button
          size="2xs"
          variant="ghost"
          disabled={index === count - 1}
          onClick={() => gallery.move(layer.id, 1)}
          aria-label={`Draw ${layer.label} lower`}
        >
          <ArrowDown aria-hidden="true" /> Down
        </Button>
        <a
          href={layer.page}
          target="_blank"
          rel="noreferrer"
          className="ml-auto text-link hover:text-link-hover hover:underline"
        >
          About
        </a>
      </div>
      <p className="text-2xs text-muted-foreground">{layer.credit}</p>
    </div>
  )
}

function LayerRow({
  entry,
  index,
  count,
  zoom,
  gallery,
}: {
  entry: GalleryEntry
  index: number
  count: number
  zoom: number
  gallery: LayerGalleryState
}) {
  const [open, setOpen] = useState(false)
  const { choice, layer } = entry
  const drawnFrom = galleryDrawnFrom(entry, zoom)
  return (
    <li className="py-1" data-testid={`gallery-row-${layer.id}`}>
      <div className="flex items-center gap-0.5">
        <Button
          size="icon-2xs"
          variant="ghost"
          aria-label={open ? `Fold ${layer.label}` : `Show ${layer.label}'s style and legend`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
        </Button>
        <Button
          size="icon-2xs"
          variant="ghost"
          aria-label={choice.visible ? `Hide ${layer.label}` : `Show ${layer.label}`}
          aria-pressed={choice.visible}
          onClick={() => gallery.update(layer.id, { visible: !choice.visible })}
        >
          {choice.visible ? <Eye className="size-3" /> : <EyeOff className="size-3 text-muted-foreground" />}
        </Button>
        <span className={cn('min-w-0 flex-1 truncate', !choice.visible && 'text-muted-foreground')} title={layer.label}>
          {layer.label}
        </span>
        <Button
          size="icon-2xs"
          variant="ghost"
          aria-label={`Take ${layer.label} off the map`}
          onClick={() => gallery.remove(layer.id)}
        >
          <X className="size-3" />
        </Button>
      </div>
      {drawnFrom !== null && (
        <p className="ml-12 text-2xs text-muted-foreground">Drawn from zoom {drawnFrom}: zoom in to see it.</p>
      )}
      {open && (
        <div className="ml-6 mt-1 border-l pl-2">
          <GalleryLayerSettings entry={entry} index={index} count={count} gallery={gallery} />
        </div>
      )}
    </li>
  )
}

function IdentifyResults({ identify, entries }: { identify: GalleryIdentify; entries: readonly GalleryEntry[] }) {
  if (!identify.point) return <p className="text-muted-foreground">Click the map to read the shown layers there.</p>
  const shown = entries.filter((e) => identify.results[e.layer.id])
  const text = (result: IdentifyResult) =>
    result.state === 'below-zoom'
      ? `Read from zoom ${result.minZoom}.`
      : result.state === 'picture'
        ? result.note
        : result.state === 'error'
          ? result.message
          : 'Nothing here.'
  return (
    <div className="space-y-1.5" data-testid="gallery-identify-results" aria-live="polite">
      <p className="text-2xs text-muted-foreground">
        At {identify.point[1].toFixed(5)}, {identify.point[0].toFixed(5)}
      </p>
      {shown.map(({ layer }) => {
        const result = identify.results[layer.id]
        return (
          <div key={layer.id}>
            <p className="flex items-center gap-1 font-medium">
              {result.state === 'loading' && <Loader2 className="size-3 animate-spin" aria-hidden="true" />}
              {layer.label}
            </p>
            {result.state === 'ready' && result.features.length > 0 ? (
              result.features.map((feature, i) => (
                <dl key={i} className="mt-0.5 grid grid-cols-[auto_1fr] gap-x-2 border-l pl-1.5">
                  {feature.rows.map((row) => (
                    <div key={row.label} className="contents">
                      <dt className="text-muted-foreground">{row.label}</dt>
                      <dd className="min-w-0 break-words">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              ))
            ) : result.state === 'loading' ? null : (
              <p className="text-muted-foreground">{text(result)}</p>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** The map's whole zoom level, followed as the map moves (each level once, not every frame). */
export function useWholeZoom(map: MapLibreMap | null | undefined) {
  const [zoom, setZoom] = useState(() => (map ? Math.floor(map.getZoom()) : 0))
  useEffect(() => {
    if (!map) return
    const read = () => setZoom(Math.floor(map.getZoom()))
    read()
    map.on('zoom', read)
    return () => {
      map.off('zoom', read)
    }
  }, [map])
  return zoom
}

/** *What's here?*: holds the map's clicks while on, and lists what each shown layer holds at the last click. */
export function GalleryIdentifyControl({
  identify,
  entries,
  disabled,
}: {
  identify: GalleryIdentify
  entries: readonly GalleryEntry[]
  /** Why it cannot take the map's clicks now (another tool holds them), or undefined. */
  disabled?: string
}) {
  return (
    <div className="space-y-1.5 text-xs">
      <Button
        size="xs"
        variant={identify.active ? 'secondary' : 'outline'}
        aria-pressed={identify.active}
        disabled={!identify.active && !!disabled}
        title={!identify.active ? disabled : undefined}
        onClick={() => identify.setActive(!identify.active)}
        data-testid="layer-gallery-identify"
      >
        <Crosshair aria-hidden="true" />
        {identify.active ? 'Stop reading the map' : "What's here?"}
      </Button>
      {identify.active && <IdentifyResults identify={identify} entries={entries} />}
    </div>
  )
}

/** What gallery layers are, behind an (i). */
export function GalleryAboutTip() {
  return (
    <InfoTip label="About gallery layers" bubbleClassName="max-w-72">
      Reference layers from the layer gallery, read live from their publishers (DataBC&apos;s map service, the prepared
      CCISS map). For reference only: they are never a constraint, never feed a search, a run or a figure, and never go
      in a project or scene file. Each layer&apos;s legend and credit are under its row.
    </InfoTip>
  )
}

export function LayerGalleryPanel({
  gallery,
  identify,
  map,
  onBrowse,
  onClose,
  identifyDisabled,
}: {
  gallery: LayerGalleryState
  identify: GalleryIdentify
  /** The map the layers are drawn on, to say when one is drawn only nearer in; by default the map it sits in. */
  map?: MapLibreMap | null
  onBrowse: () => void
  onClose: () => void
  /** Why *What's here* cannot take clicks now (another tool holds them), or undefined. */
  identifyDisabled?: string
}) {
  const [folded, setFolded] = useState(false)
  const context = useContext(MapContext)
  const zoom = useWholeZoom(map ?? context?.map)
  const { entries } = gallery
  return (
    <section
      className="w-64 max-w-full overflow-y-auto overscroll-none rounded-md border bg-background/95 p-2 text-xs shadow-sm"
      style={{ maxHeight: 'inherit' }}
      aria-label="Gallery layers"
      data-testid="layer-gallery-panel"
      data-map-chrome=""
      data-map-export-ignore
    >
      <div className="flex items-center gap-1">
        <Layers3 className="size-3.5 shrink-0" aria-hidden="true" />
        <h3 className="min-w-0 flex-1 truncate font-semibold">Gallery layers</h3>
        <GalleryAboutTip />
        <Button
          size="icon-2xs"
          variant="ghost"
          aria-label="Add layers from the gallery"
          onClick={onBrowse}
          data-testid="layer-gallery-browse"
        >
          <Plus className="size-3" />
        </Button>
        <Button
          size="icon-2xs"
          variant="ghost"
          aria-label={folded ? 'Show gallery layers' : 'Fold gallery layers'}
          aria-expanded={!folded}
          onClick={() => setFolded(!folded)}
        >
          {folded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3 rotate-[-90deg]" />}
        </Button>
        <Button size="icon-2xs" variant="ghost" aria-label="Close the gallery layers card" onClick={onClose}>
          <X className="size-3" />
        </Button>
      </div>
      {!folded && (
        <div className="mt-1 space-y-2">
          {entries.some((e) => e.choice.visible) && (
            <div className="border-b pb-2">
              <GalleryIdentifyControl identify={identify} entries={entries} disabled={identifyDisabled} />
            </div>
          )}
          {entries.length === 0 ? (
            <p className="text-muted-foreground">
              No layers yet.{' '}
              <button type="button" className="text-link hover:text-link-hover hover:underline" onClick={onBrowse}>
                Open the gallery
              </button>{' '}
              to add BEC zones, tenures, wildlife ranges and more.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {entries.map((entry, index) => (
                <LayerRow
                  key={entry.layer.id}
                  entry={entry}
                  index={index}
                  count={entries.length}
                  zoom={zoom}
                  gallery={gallery}
                />
              ))}
            </ul>
          )}
          {entries.length > 0 && gallery.full && (
            <InlineAlert>This map holds as many gallery layers as it can. Take one off to add another.</InlineAlert>
          )}
        </div>
      )}
    </section>
  )
}
