/**
 * What a gallery layer is before it is added: a live picture of it where there is something to see, its
 * legend and licence. The same card as the trip planner's (`LayerCard`), beside the gallery's search.
 */
import { useEffect, useMemo } from 'react'
import { LayerCard } from '@pgmaps/geo-toolkit/ui/layer-card'
import { Map, useMap } from '@/components/ui/map'
import { useSettled } from '@/hooks/useSettled'
import { firstSymbolLayerId } from '@/lib/layerGallery/order'
import { defaultChoice } from '@/lib/layerGallery/selection'
import type { GalleryLayer, GalleryPreview } from '@/lib/layerGallery/types'
import { cn } from '@/lib/utils'
import { GalleryLegendList } from './GalleryLegendList'
import { GalleryMapLayers } from './GalleryMapLayers'

/** A pointer running down the list settles before the picture changes. */
const SETTLE_MS = 160
const LEGEND_ROWS = 6

function PreviewView({ at, zoom }: GalleryPreview) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (map && isLoaded) map.jumpTo({ center: at, zoom })
  }, [map, isLoaded, at, zoom])
  return null
}

/** One small map for every layer: moving down the list changes what it draws, and nothing is built again. */
function PreviewMap({ layer, preview }: { layer: GalleryLayer; preview: GalleryPreview }) {
  // Drawn a little stronger than on a working map, where it must not hide the tool's own layers.
  const entries = useMemo(
    () => [{ layer, choice: { ...defaultChoice(layer), opacity: Math.max(layer.opacity, 0.7) } }],
    [layer],
  )
  return (
    <Map
      essentials={false}
      controls={null}
      center={preview.at}
      zoom={preview.zoom}
      interactive={false}
      attributionControl={false}
      loader="spinner"
    >
      <PreviewView {...preview} />
      <GalleryMapLayers entries={entries} prefix="gallery-card-" anchor={firstSymbolLayerId} />
    </Map>
  )
}

export function GalleryLayerCard({ layer, className }: { layer: GalleryLayer; className?: string }) {
  const settled = useSettled(layer, SETTLE_MS)
  const { access } = layer
  return (
    <LayerCard
      className={cn('overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground', className)}
      picture={
        settled.preview ? (
          <PreviewMap layer={settled} preview={settled.preview} />
        ) : (
          <p className="flex h-full items-center justify-center p-6 text-center text-xs text-muted-foreground">
            Its publisher has nothing to draw at present.
          </p>
        )
      }
      title={layer.label}
      description={layer.detail}
      facts={[
        { label: 'Pictured', value: layer.preview?.place },
        { label: 'Drawn', value: access.kind === 'categorical-blocks' ? undefined : `From zoom ${access.minZoom}` },
        { label: 'Licence', value: layer.licence },
        { label: 'Checked', value: layer.checked },
        { label: 'Caution', value: layer.caution },
      ]}
    >
      <div className="space-y-3 border-t border-border pt-3 text-xs">
        <GalleryLegendList layer={settled} style={defaultChoice(settled).style} limit={LEGEND_ROWS} />
      </div>
    </LayerCard>
  )
}
