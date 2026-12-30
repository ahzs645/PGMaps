/**
 * The gallery layers a tool has added, drawn on its map: WMS layers as tiles that load as the map moves
 * (a change of style hands over, `MapRasterHandoff`, so a year of burn severity swaps without a blank),
 * prepared rasters block by block (`MapCategoricalRaster`). They sit together directly under the tool's
 * anchor layer, first on top, and are put back there whenever the style changes. Display only.
 */
import { lazy, Suspense, useEffect, useState } from 'react'
import { useMap } from '@/components/ui/map'
import type { CategoricalRasterPick } from '@/components/ui/map-categorical-raster'
import { handoffLayerId, MapRasterHandoff, useMapLayerHandoff } from '@/components/ui/map-raster-handoff'
import { belowAnchorMoves, galleryMapLayerId } from '@/lib/layerGallery/order'
import { CATEGORICAL_PALETTES } from '@/lib/layerGallery/palettes'
import type { TilesAccess, WmsAccess } from '@/lib/layerGallery/types'
import { tilesUrl } from '@/lib/layerGallery/tileChoices'
import { WMS_TILE_SIZE, wmsTileUrl } from '@/lib/layerGallery/wms'
import type { GalleryEntry } from './useLayerGallery'
import { GallerySnapshot } from './GallerySnapshot'
import { registerWmsRetryTiles } from './wmsRetryProtocol'

/**
 * Prepared rasters draw through deck.gl, loaded only when one is shown: a map whose page carries another deck.gl
 * (the LiDAR maps' plugin) cannot load a second version, and offers no prepared raster (`LayerGalleryDialog`'s
 * `offers`).
 */
const MapCategoricalRaster = lazy(() =>
  import('@/components/ui/map-categorical-raster').then((m) => ({ default: m.MapCategoricalRaster })),
)

/** WMS tiles are drawn as rendered pictures: past this zoom MapLibre enlarges the last ones. */
const WMS_MAX_ZOOM = 20
/** A short fade, so a finer tile does not pop over the coarser one it replaces. */
const WMS_FADE_MS = 150

export interface GalleryAnchor {
  /** The layer gallery layers go directly under, or undefined for the top of the stack. */
  (layers: ReadonlyArray<{ id: string; type: string }>): string | undefined
}

/** Every MapLibre layer id a gallery entry can draw under (its hand-off's two layers). */
const entryLayerIds = (prefix: string, id: string) => {
  const base = galleryMapLayerId(prefix, id)
  return [handoffLayerId(base, 0), handoffLayerId(base, 1)]
}

/** Keeps the gallery's layers together under the anchor, in order, as layers come and go and the style changes. */
function useKeepBelowAnchor(prefix: string, ids: readonly string[], anchor: GalleryAnchor) {
  const { map, isLoaded } = useMap()
  const key = ids.join('\n')
  useEffect(() => {
    if (!map || !isLoaded || !key) return
    const layerIds = key.split('\n').flatMap((id) => entryLayerIds(prefix, id))
    let placing = false
    const place = () => {
      if (placing) return
      const layers = map.getStyle()?.layers
      const before = layers && anchor(layers)
      if (!layers || !before) return
      placing = true
      try {
        for (const [layer, target] of belowAnchorMoves(layers, layerIds, before)) map.moveLayer(layer, target)
      } catch {
        // The style is being replaced; the next `styledata` places them.
      } finally {
        placing = false
      }
    }
    place()
    map.on('styledata', place)
    return () => {
      map.off('styledata', place)
    }
  }, [map, isLoaded, key, prefix, anchor])
}

function WmsGalleryLayer({
  entry,
  access,
  prefix,
  beforeId,
}: {
  entry: GalleryEntry
  access: WmsAccess
  prefix: string
  beforeId: string | undefined
}) {
  const { choice, layer } = entry
  // A layer some of DataBC's servers do not hold is read through the retry protocol, registered before its tiles.
  if (access.retries) registerWmsRetryTiles()
  const url = wmsTileUrl(access, choice.style)
  const handoff = useMapLayerHandoff(
    galleryMapLayerId(prefix, layer.id),
    choice.visible ? { key: url, value: { url, credit: layer.credit } } : null,
  )
  return (
    <MapRasterHandoff
      handoff={handoff}
      opacity={choice.opacity}
      layer={(shown) => ({
        tiles: [shown.url],
        tileSize: WMS_TILE_SIZE,
        minZoom: access.minZoom,
        maxZoom: WMS_MAX_ZOOM,
        fadeDuration: WMS_FADE_MS,
        attribution: shown.credit,
        beforeId,
      })}
    />
  )
}

/** A tile layer's pictures, handed over like a WMS style when a choice changes (a species, a period). */
function TilesGalleryLayer({
  entry,
  access,
  prefix,
  beforeId,
}: {
  entry: GalleryEntry
  access: TilesAccess
  prefix: string
  beforeId: string | undefined
}) {
  const { choice, layer } = entry
  const url = tilesUrl(access, choice.style)
  const handoff = useMapLayerHandoff(
    galleryMapLayerId(prefix, layer.id),
    choice.visible ? { key: url, value: { url, credit: layer.credit } } : null,
  )
  return (
    <MapRasterHandoff
      handoff={handoff}
      opacity={choice.opacity}
      layer={(shown) => ({
        tiles: [shown.url],
        tileSize: access.tileSize,
        minZoom: access.minZoom,
        // The server's deepest tiles; MapLibre enlarges them past it.
        maxZoom: access.maxZoom,
        fadeDuration: WMS_FADE_MS,
        attribution: shown.credit,
        beforeId,
      })}
    />
  )
}

export function GalleryMapLayers({
  entries,
  prefix,
  anchor,
  onPick,
}: {
  entries: readonly GalleryEntry[]
  /** Map layer ids start with this (`road-gallery-`), so a tool's own ordering rules can recognise them. */
  prefix: string
  anchor: GalleryAnchor
  /** A prepared raster's value at a click, for identify. */
  onPick?: (layerId: string, pick: CategoricalRasterPick) => void
}) {
  const { map, isLoaded } = useMap()
  // The anchor as the style stands, so a layer is added in its place rather than on top and then moved.
  const [beforeId, setBeforeId] = useState<string | undefined>()
  useEffect(() => {
    if (!map || !isLoaded) return
    const find = () => {
      const layers = map.getStyle()?.layers
      setBeforeId(layers ? anchor(layers) : undefined)
    }
    find()
    map.on('styledata', find)
    return () => {
      map.off('styledata', find)
    }
  }, [map, isLoaded, anchor])
  useKeepBelowAnchor(
    prefix,
    entries.map((e) => e.layer.id),
    anchor,
  )
  if (!map || !isLoaded) return null
  const placed = beforeId && map.getLayer(beforeId) ? beforeId : undefined
  return (
    <div data-map-chrome="" className="pointer-events-none absolute bottom-8 left-3 z-10 max-w-xs space-y-1">
      {entries.map((entry) => {
        const access = entry.layer.access
        if (access.kind === 'snapshot')
          return entry.choice.visible ? (
            <GallerySnapshot
              key={entry.layer.id}
              id={entryLayerIds(prefix, entry.layer.id)[0]}
              entry={entry}
              access={access}
              beforeId={placed}
            />
          ) : null
        if (access.kind === 'wms')
          return (
            <WmsGalleryLayer key={entry.layer.id} entry={entry} access={access} prefix={prefix} beforeId={placed} />
          )
        if (access.kind === 'tiles')
          return (
            <TilesGalleryLayer key={entry.layer.id} entry={entry} access={access} prefix={prefix} beforeId={placed} />
          )
        if (!entry.choice.visible) return null
        const style = access.styles.find((s) => s.id === entry.choice.style) ?? access.styles[0]
        const palette = CATEGORICAL_PALETTES[style.palette]
        return (
          <Suspense key={entry.layer.id} fallback={null}>
            <MapCategoricalRaster
              manifestUrl={style.manifest}
              colorForValue={palette.color}
              opacity={entry.choice.opacity}
              attribution={entry.layer.credit}
              beforeId={placed}
              onPick={(pick) => onPick?.(entry.layer.id, pick)}
              onStatus={() => {}}
            />
          </Suspense>
        )
      })}
    </div>
  )
}
