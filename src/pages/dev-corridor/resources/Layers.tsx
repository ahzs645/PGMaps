import { useEffect, useState } from 'react'
import { Layers3, Mountain, Plus } from 'lucide-react'
import {
  GalleryLayerGroup,
  galleryLayerSwitches,
  type GalleryLayersEntry,
} from '@/components/layer-gallery/GalleryLayerGroup'
import { GalleryMapLayers, type GalleryAnchor } from '@/components/layer-gallery/GalleryMapLayers'
import { GalleryIdentifyClicks } from '@/components/layer-gallery/GalleryIdentifyClicks'
import { LayerGalleryDialog } from '@/components/layer-gallery/LayerGalleryDialog'
import { useLayerGallery } from '@/components/layer-gallery/useLayerGallery'
import { useGalleryIdentify } from '@/components/layer-gallery/useGalleryIdentify'
import {
  BaseMapGroup,
  LayerSwitchGroup,
  type BasemapChoice,
  type MapLayerSwitch,
} from '@/components/map-layers/LayerTree'
import { MapLayersPane } from '@/components/map-layers/MapLayersPane'
import { IMAGERY_BASEMAPS } from '@/components/ui/map-satellite-imagery'
import { Button } from '@/components/ui/button'
import type { MapRef } from '@/components/ui/map'
import { galleryLayer } from '@/lib/layerGallery/catalogue'
import { themes, topics, type Theme, type Mode } from './model'
import type { Surface } from './Scene'

const anchor: GalleryAnchor = (layers) => layers.find((l) => l.id === 'reference')?.id
const galleryPrefix = 'resources-gallery-'

export function useReferences(theme: Theme, open: boolean, map: MapRef | null) {
  const mining = useLayerGallery('corridor-mining')
  const forests = useLayerGallery('corridor-forests')
  const energy = useLayerGallery('corridor-energy')
  const state = { mining, forests, energy }[theme]
  const identify = useGalleryIdentify(state.entries)
  const [browse, setBrowse] = useState(false)
  const { setActive } = identify
  useEffect(() => {
    if (!open) setActive(false)
  }, [open, setActive])
  const gallery: GalleryLayersEntry = { state, identify, map, onBrowse: () => setBrowse(true) }
  return {
    gallery,
    layers: (
      <>
        <GalleryMapLayers prefix={galleryPrefix} entries={state.entries} anchor={anchor} onPick={identify.takePick} />
        {open && <GalleryIdentifyClicks prefix={galleryPrefix} identify={identify} />}
      </>
    ),
    dialog: <LayerGalleryDialog open={browse} onOpenChange={setBrowse} gallery={state} />,
    current: state.entries.some((entry) => entry.choice.visible && entry.layer.id === 'current-fires'),
  }
}

export function Layers({
  theme,
  mode,
  network,
  gallery,
  surface,
  change,
  onClose,
}: {
  theme: Theme
  mode: Mode
  network: boolean
  gallery: GalleryLayersEntry
  surface: Surface
  change: (patch: Partial<Surface>) => void
  onClose: () => void
}) {
  const { state } = gallery
  const list: MapLayerSwitch[] = [
    {
      key: 'sites',
      name: network ? 'Existing grid markers' : topics[mode].label,
      description: network ? 'Plants and selected turbine or dam layers' : topics[mode].note,
      visible: surface.sites,
      onVisibleChange: (sites) => change({ sites }),
      alone: mode === 'loss',
    },
    {
      key: 'labels',
      name: 'Labels',
      description: 'Towns and selected places',
      visible: surface.labels,
      onVisibleChange: (labels) => change({ labels }),
    },
    {
      key: 'boundary',
      name: 'Provincial outline',
      description: 'Generalized mainland and large islands at overview scale',
      visible: surface.boundary,
      onVisibleChange: (boundary) => change({ boundary }),
    },
  ]
  if (theme === 'energy')
    list.push({
      key: 'grid',
      name: 'Transmission routes',
      description: 'Simplified BC Transmission Lines',
      visible: surface.grid,
      onVisibleChange: (grid) => change({ grid }),
    })
  const terrain: MapLayerSwitch = {
    key: 'terrain',
    name: '3D terrain',
    description: 'Terrarium elevation model at 1.5× height',
    visible: surface.terrain,
    onVisibleChange: (terrain) => change({ terrain }),
    alone: true,
  }
  const basemap: BasemapChoice = {
    value: surface.base,
    options: IMAGERY_BASEMAPS,
    shown: surface.shown,
    onShownChange: (shown) => change({ shown }),
    onChange: (base) => change({ base: base === 'satellite' ? 'satellite' : 'map', shown: true }),
  }
  const suggestions = themes[theme].layers.map(galleryLayer).filter((layer) => layer && !state.has(layer.id))
  return (
    <>
      <MapLayersPane
        testId="resource-layers"
        onClose={onClose}
        basemap={basemap}
        overlays={[...list, ...galleryLayerSwitches(gallery)]}
        top={
          <div className="space-y-2 text-xs text-muted-foreground">
            {suggestions.length > 0 && (
              <>
                <p>{state.full ? 'Remove a layer to add another.' : 'Add a reference layer'}</p>
                <div className="flex flex-wrap gap-1">
                  {suggestions.map(
                    (layer) =>
                      layer && (
                        <Button
                          key={layer.id}
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={state.full}
                          onClick={() => state.add(layer)}
                        >
                          <Plus className="size-3" />
                          {layer.label}
                        </Button>
                      ),
                  )}
                </div>
              </>
            )}
            <p>Reference layers have their own dates. Zoom in and turn on “What’s here?” to read them.</p>
          </div>
        }
      >
        <LayerSwitchGroup name="Resources" icon={<Layers3 className="size-3.5" />} layers={list} />
        <GalleryLayerGroup gallery={gallery} testId="resource-gallery" addTestId="resource-gallery-add" />
        <LayerSwitchGroup name="Terrain" icon={<Mountain className="size-3.5" />} layers={[terrain]} />
        <BaseMapGroup basemap={basemap} />
      </MapLayersPane>
    </>
  )
}
