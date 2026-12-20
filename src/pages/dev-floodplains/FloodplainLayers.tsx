/**
 * The page's map layers: the chosen group's COG as tiles through the shared hand-off (a change of
 * group or look loads behind the shown one and swaps in one frame), the valley floors delineated in
 * the browser as one picture, and the legend.
 */
import { useEffect } from 'react'
import { useMap } from '@/components/ui/map'
import { MapImageLayer } from '@/components/ui/map-layers'
import { MapHandoffNote, MapRasterHandoff, useMapLayerHandoff } from '@/components/ui/map-raster-handoff'
import { LegendItem, MapLegendNote, MapLegendPanel, MapLegendSection } from '@/components/ui/map-panels'
import { registerFloodplainTiles } from '@/lib/floodplain/floodplainClient'
import { FLOODPLAIN_CREDIT, type FloodplainItem } from '@/lib/floodplain/stac'
import {
  CHANGE_COLOURS,
  CHANGE_LABELS,
  FLOODPLAIN_TILE_MAX_ZOOM,
  FLOODPLAIN_TILE_MIN_ZOOM,
  floodplainTileUrl,
} from '@/lib/floodplain/tiles'
import { IO_LULC_CLASSES } from '@/lib/floodplain/transition'
import { MRDEM_MAP_CREDIT, VALLEY_COLOUR } from '@/lib/floodplain/vcaRun'

export type MapLook = 'change' | 'landcover-2017' | 'landcover-2023'
export const LOOK_LABELS: Record<MapLook, string> = {
  change: 'Change 2017–2023',
  'landcover-2017': 'Land cover 2017',
  'landcover-2023': 'Land cover 2023',
}
/** The map control's short labels (the legend's title takes the long ones). */
export const LOOK_SHORT: Record<MapLook, string> = {
  change: 'Change',
  'landcover-2017': '2017',
  'landcover-2023': '2023',
}
export const FLOODPLAIN_LAYER_ID = 'floodplain-change'
export const VALLEY_LAYER_ID = 'floodplain-valley'

export interface ValleyPicture {
  image: ImageBitmap
  bounds: [number, number, number, number]
}

function tileRequest(item: FloodplainItem | null, look: MapLook) {
  if (!item) return null
  const href = look === 'change' ? item.transitionHref : item.classifiedHrefs[look === 'landcover-2017' ? 2017 : 2023]
  if (!href) return null
  const tiles = floodplainTileUrl(item.epsg, href, look === 'change' ? 'change' : 'landcover')
  return { key: tiles, value: { tiles, bbox: item.bbox } }
}

/** Fits the map to a group when it is chosen (not on every render). */
export function FitToItem({ item }: { item: FloodplainItem | null }) {
  const { map, isLoaded } = useMap()
  const id = item?.id
  useEffect(() => {
    if (!map || !isLoaded || !item) return
    const [w, s, e, n] = item.bbox
    map.fitBounds(
      [
        [w, s],
        [e, n],
      ],
      { padding: 40, duration: 0 },
    )
    // Only a new group moves the camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, isLoaded, id])
  return null
}

export function FloodplainLayers({
  item,
  look,
  visible,
  valley,
}: {
  item: FloodplainItem | null
  look: MapLook
  visible: boolean
  valley: ValleyPicture | null
}) {
  registerFloodplainTiles()
  const handoff = useMapLayerHandoff(FLOODPLAIN_LAYER_ID, visible ? tileRequest(item, look) : null)
  const [w, s, e, n] = valley?.bounds ?? [0, 0, 0, 0]
  return (
    <>
      <MapRasterHandoff
        handoff={handoff}
        opacity={0.9}
        layer={({ tiles, bbox }) => ({
          tiles: [tiles],
          tileSize: 256,
          minZoom: FLOODPLAIN_TILE_MIN_ZOOM,
          maxZoom: FLOODPLAIN_TILE_MAX_ZOOM,
          bounds: bbox,
          resampling: 'nearest',
          fadeDuration: 0,
          attribution: FLOODPLAIN_CREDIT,
        })}
      />
      <MapHandoffNote handoff={handoff}>Loading the new layer. The map still shows the previous one.</MapHandoffNote>
      {valley && (
        <MapImageLayer
          id={VALLEY_LAYER_ID}
          image={valley.image}
          coordinates={[
            [w, n],
            [e, n],
            [e, s],
            [w, s],
          ]}
          attribution={MRDEM_MAP_CREDIT}
        />
      )}
    </>
  )
}

export function FloodplainLegend({
  look,
  valley,
  visible,
  onToggleVisible,
}: {
  look: MapLook
  valley: boolean
  visible: boolean
  onToggleVisible: () => void
}) {
  const [r, g, b] = VALLEY_COLOUR
  const rows =
    look === 'change'
      ? (Object.keys(CHANGE_COLOURS) as (keyof typeof CHANGE_COLOURS)[]).map((key) => ({
          key,
          color: CHANGE_COLOURS[key],
          label: CHANGE_LABELS[key],
        }))
      : IO_LULC_CLASSES.filter((c) => c.code !== 0).map((c) => ({ key: String(c.code), color: c.color, label: c.name }))
  return (
    <MapLegendPanel title="Legend" collapsible defaultCollapsed="mobile">
      <MapLegendSection
        title={LOOK_LABELS[look]}
        actions={
          <label className="flex cursor-pointer items-center gap-1.5 text-xs">
            <input type="checkbox" checked={visible} onChange={onToggleVisible} className="size-3 accent-primary" />
            Show
          </label>
        }
        columns={look === 'change' ? 1 : 2}
      >
        {rows.map((row) => (
          <LegendItem key={row.key} color={row.color} label={row.label} swatchShape="square" active={visible} />
        ))}
      </MapLegendSection>
      {valley && (
        <MapLegendSection className="mt-2">
          <LegendItem color={`rgb(${r} ${g} ${b})`} label="Valley floor delineated here" swatchShape="square" />
        </MapLegendSection>
      )}
      <MapLegendNote className="mt-2 px-0">
        Floodplain at flood factor 4, land cover from 10 m IO LULC. A screen for where to look, not validated change.
      </MapLegendNote>
    </MapLegendPanel>
  )
}
