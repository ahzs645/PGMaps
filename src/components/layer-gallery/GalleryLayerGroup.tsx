/**
 * The layer gallery's layers as a group of a map's Layers list (docs/layer-gallery.md, **Where they are listed**):
 * each layer with its eye, its settings under its row, and *What's here?* over them. The road designer's Layers and
 * the visual quality plan's both list them through this group, never a card beside the list.
 */
import { useState } from 'react'
import { Library, Plus, Trash2 } from 'lucide-react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { Button } from '@/components/ui/button'
import {
  LayerBranch,
  LayerEye,
  layerQuietActionClass,
  layerRowActionClass,
  type MapLayerSwitch,
} from '@/components/map-layers/LayerTree'
import { cn } from '@/lib/utils'
import {
  GalleryAboutTip,
  GalleryIdentifyControl,
  GalleryLayerSettings,
  galleryDrawnFrom,
  useWholeZoom,
} from './LayerGalleryPanel'
import type { GalleryIdentify } from './useGalleryIdentify'
import type { LayerGalleryState } from './useLayerGallery'

/** What a map hands its Layers list for the gallery's group. */
export type GalleryLayersEntry = {
  state: LayerGalleryState
  identify: GalleryIdentify
  /** Why *What's here?* cannot take the map's clicks now (a tool in hand, the road view). */
  identifyDisabled?: string
  /** The map, to say when a shown layer is drawn only nearer in. */
  map?: MapLibreMap | null
  /** Opens the gallery to add layers. */
  onBrowse: () => void
  /** Why the gallery cannot draw now (a project on the flat plane). */
  unavailable?: string
}

/**
 * The gallery's layers as switches, for *Hide all*: they read from the network, like the imagery, so they are hidden
 * by it and shown again only by their own eye (`alone`).
 */
export function galleryLayerSwitches(gallery: GalleryLayersEntry | undefined): MapLayerSwitch[] {
  return (gallery && !gallery.unavailable ? gallery.state.entries : []).map(({ layer, choice }) => ({
    key: `gallery:${layer.id}`,
    name: layer.label,
    description: layer.detail,
    visible: choice.visible,
    alone: true,
    onVisibleChange: (visible) => gallery?.state.update(layer.id, { visible }),
  }))
}

export function GalleryLayerGroup({
  gallery,
  title = 'Reference layers from the layer gallery',
  testId,
  addTestId,
  defaultOpen = true,
}: {
  gallery: GalleryLayersEntry
  /** The group's tooltip: where the layers draw on this map. */
  title?: string
  testId?: string
  /** The **+** button's test id. */
  addTestId?: string
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const zoom = useWholeZoom(gallery.map)
  const rows = galleryLayerSwitches(gallery)
  const shown = rows.some((row) => row.visible)
  const { state } = gallery
  return (
    <li data-gallery-group="" data-testid={testId}>
      <LayerBranch
        name="Layer gallery"
        detail={state.entries.length ? String(state.entries.length) : undefined}
        title={gallery.unavailable ?? title}
        icon={<Library className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
        open={open}
        toggle={() => setOpen(!open)}
        muted={!shown}
        actions={
          <>
            <Button
              size="icon-xs"
              variant="ghost"
              className={layerRowActionClass}
              aria-label="Add layers from the layer gallery"
              title={gallery.unavailable ?? 'Add BEC zones, tenures, wildlife ranges and more'}
              disabled={!!gallery.unavailable || state.full}
              onClick={gallery.onBrowse}
              data-testid={addTestId}
            >
              <Plus aria-hidden="true" />
            </Button>
            {rows.length > 0 && (
              <LayerEye
                visible={shown}
                label="every gallery layer"
                title={shown ? 'Hide every gallery layer' : 'Show every gallery layer'}
                onToggle={() => {
                  for (const row of rows) if (row.visible === shown) row.onVisibleChange(!shown)
                }}
              />
            )}
          </>
        }
      >
        {gallery.unavailable ? (
          <p className="py-1 pl-1 text-xs text-muted-foreground">{gallery.unavailable}</p>
        ) : state.entries.length === 0 ? (
          <p className="flex items-start gap-1 py-1 pl-1 text-xs text-muted-foreground">
            <span>
              <button
                type="button"
                className="text-link hover:text-link-hover hover:underline"
                onClick={gallery.onBrowse}
              >
                Add from the gallery
              </button>
              : BEC zones, tenures, parks, wildlife ranges, mines and more, read live for reference.
            </span>
            <GalleryAboutTip />
          </p>
        ) : (
          <>
            {shown && (
              <div className="flex items-start gap-1 py-1 pl-1">
                <GalleryIdentifyControl
                  identify={gallery.identify}
                  entries={state.entries}
                  disabled={gallery.identifyDisabled}
                />
                <span className="ml-auto pt-1">
                  <GalleryAboutTip />
                </span>
              </div>
            )}
            <ul>
              {state.entries.map((entry, index) => {
                const { layer, choice } = entry
                const isOpen = expanded[layer.id] ?? false
                const drawnFrom = galleryDrawnFrom(entry, zoom)
                return (
                  <li key={layer.id} data-gallery-layer={layer.id}>
                    <LayerBranch
                      name={layer.label}
                      title={layer.detail}
                      icon={null}
                      guide={false}
                      open={isOpen}
                      toggle={() => setExpanded((previous) => ({ ...previous, [layer.id]: !isOpen }))}
                      muted={!choice.visible}
                      tag={drawnFrom !== null ? `from zoom ${drawnFrom}` : undefined}
                      actions={
                        <>
                          <LayerEye
                            visible={choice.visible}
                            label={layer.label}
                            title={choice.visible ? 'Hide layer' : 'Show layer'}
                            onToggle={() => state.update(layer.id, { visible: !choice.visible })}
                          />
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            className={cn(layerRowActionClass, layerQuietActionClass)}
                            aria-label={`Take ${layer.label} off the map`}
                            title="Take off the map (it stays in the gallery)"
                            onClick={() => state.remove(layer.id)}
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </>
                      }
                    >
                      <GalleryLayerSettings entry={entry} index={index} count={state.entries.length} gallery={state} />
                    </LayerBranch>
                  </li>
                )
              })}
            </ul>
            {state.full && (
              <p className="py-1 pl-1 text-2xs text-muted-foreground">
                The map holds as many gallery layers as it can: take one off to add another.
              </p>
            )}
          </>
        )}
      </LayerBranch>
    </li>
  )
}
