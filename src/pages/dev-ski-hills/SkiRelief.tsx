import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { pageDem } from '@/lib/offlinePacks/web/pageDem'
import { MapTerrain, type MapTerrainProps } from '@/components/ui/map-layers'
import type { TreeSource } from './skiDestinations'
import { SkiForest } from './SkiForest'
import { lookChanges, type SkiLook } from './looks'
import {
  reliefPlace,
  WINTER,
  WINTER_INTERVALS,
  contourLabelLayout,
  contourLabelPaint,
  contourLinePaint,
  CONTOUR_LABEL_ZOOM,
  type WinterPalette,
} from './winterStyle'

// Mapterhorn's tiles, or a downloaded area's when the page opened with no network (docs/offline-packs.md, The web).
const SKI_DEM = pageDem(MAPTERHORN_DEM)
const DEM: MapTerrainProps['dem'] = SKI_DEM
const [TILES] = DEM.tiles
// The contours read two zooms short of Mapterhorn's 512-pixel tiles; a pack's 256-pixel tiles stop at 12 already.
const CONTOUR_DEM_ZOOM = SKI_DEM.tileSize === 512 ? SKI_DEM.maxZoom - 2 : SKI_DEM.maxZoom

const paint = (map: maplibregl.Map, layer: string, values: Record<string, unknown>) => {
  for (const [property, value] of Object.entries(values))
    map.setPaintProperty(layer, property as Parameters<maplibregl.Map['setPaintProperty']>[1], value as never)
}

const CONTOURS = 'ski-contours'
let contourTiles: Promise<string> | null = null
/** One source and protocol for the app: MapLibre's protocols are global. */
function contourUrl(): Promise<string> {
  contourTiles ??= import('maplibre-contour').then(({ default: mlcontour }) => {
    const source = new mlcontour.DemSource({
      url: TILES,
      encoding: 'terrarium',
      maxzoom: CONTOUR_DEM_ZOOM,
      worker: true,
      id: 'ski-hill-dem',
    })
    source.setupMaplibre(maplibregl)
    return source.contourProtocolUrl({ thresholds: WINTER_INTERVALS, contourLayer: 'contours' })
  })
  return contourTiles
}

const CONTOUR_LAYERS = [`${CONTOURS}-minor`, `${CONTOURS}-major`, `${CONTOURS}-height`]
const showContours = (map: maplibregl.Map, visible: boolean) => {
  for (const id of CONTOUR_LAYERS)
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
}

const paintContours = (map: maplibregl.Map, palette: WinterPalette) => {
  const [minor, major, height] = CONTOUR_LAYERS
  if (!map.getLayer(minor)) return
  paint(map, minor, contourLinePaint(false, palette))
  paint(map, major, contourLinePaint(true, palette))
  paint(map, height, contourLabelPaint(palette))
}

/** Shown, hidden and coloured in place, never added again: hidden lines ask for no tiles, and showing them keeps those read. */
function Contours({
  beforeId,
  visible,
  palette,
}: {
  beforeId: string | undefined
  visible: boolean
  palette: WinterPalette
}) {
  const { map, isLoaded } = useMap()
  const shown = useRef(visible)
  useEffect(() => {
    shown.current = visible
    if (map && isLoaded && map.getStyle()) showContours(map, visible)
  }, [map, isLoaded, visible])
  const colours = useRef(palette)
  useEffect(() => {
    colours.current = palette
    if (map && isLoaded && map.getStyle()) paintContours(map, palette)
  }, [map, isLoaded, palette])
  useEffect(() => {
    if (!map || !isLoaded) return
    let gone = false
    const ids = CONTOUR_LAYERS
    void contourUrl().then((url) => {
      if (gone || !map.getStyle() || map.getSource(CONTOURS)) return
      map.addSource(CONTOURS, { type: 'vector', tiles: [url], minzoom: 11, maxzoom: 16, attribution: DEM.attribution })
      const under = beforeId && map.getLayer(beforeId) ? beforeId : undefined
      const line = (major: boolean): maplibregl.LineLayerSpecification => ({
        id: major ? ids[1] : ids[0],
        type: 'line',
        source: CONTOURS,
        'source-layer': 'contours',
        filter: major ? ['>', ['get', 'level'], 0] : ['==', ['get', 'level'], 0],
        layout: { 'line-join': 'round' },
        paint: contourLinePaint(major, colours.current),
      })
      map.addLayer(line(false), under)
      map.addLayer(line(true), under)
      map.addLayer(
        {
          id: ids[2],
          type: 'symbol',
          source: CONTOURS,
          'source-layer': 'contours',
          minzoom: CONTOUR_LABEL_ZOOM,
          filter: ['>', ['get', 'level'], 0],
          layout: contourLabelLayout([
            'Montserrat Medium',
            'Open Sans Regular',
            'Noto Sans Regular',
            'Noto Sans CJK JP Regular',
          ]),
          paint: contourLabelPaint(colours.current),
        },
        under,
      )
      showContours(map, shown.current)
    })
    return () => {
      gone = true
      if (!map.getStyle()) return
      for (const id of ids) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(CONTOURS)) map.removeSource(CONTOURS)
    }
  }, [map, isLoaded, beforeId])
  return null
}

/**
 * The hill's ground: snow and woods, blue shading and contours, raised into 3D when `terrain` is on.
 * Under imagery only the shading is left.
 */
export function SkiRelief({
  terrain,
  contours = true,
  exaggeration,
  shading,
  winter,
  trees,
  look,
  style,
  treeSource,
  coverUrl,
  treesUrl,
  treesBeforeId,
}: {
  terrain: boolean
  /** The contour lines, on the winter map only (the map's options). */
  contours?: boolean
  /** Times the heights are drawn. */
  exaggeration: number
  /** How hard the slopes are shaded, 0 to 1. */
  shading: number
  /** The winter map, not imagery. */
  winter: boolean
  /** The single trees, on the winter map only. */
  trees: boolean
  look: SkiLook
  /** The street map before any look, and the look it was put on the map in; null when it did not load. */
  style: { base: maplibregl.StyleSpecification; look: SkiLook } | null
  treeSource: TreeSource
  coverUrl: string
  treesUrl: string
  treesBeforeId: string
}) {
  const { map, isLoaded } = useMap()
  const [beforeId, setBeforeId] = useState<string>()
  const [placed, setPlaced] = useState(false)
  useEffect(() => {
    if (!map || !isLoaded) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- The style's layers are known only once it has loaded.
    setBeforeId(reliefPlace(map.getStyle().layers.map((layer) => layer.id)))
    setPlaced(true)
  }, [map, isLoaded])
  // The look goes on in place: a new style would blank the map. A style loaded again starts from its own look.
  const painted = useRef(style?.look)
  useEffect(() => {
    if (!map || !isLoaded || !placed) return
    if (style && painted.current && painted.current !== look) {
      for (const { layer, property, value } of lookChanges(style.base, painted.current, look))
        if (map.getLayer(layer)) paint(map, layer, { [property]: value })
      painted.current = look
    }
    // MapLibre shades steep ground black unless told otherwise, which turns a mountain to slate.
    if (map.getLayer('ski-hillshade'))
      paint(map, 'ski-hillshade', {
        'hillshade-shadow-color': look.palette.shadow,
        'hillshade-highlight-color': look.palette.highlight,
        'hillshade-accent-color': look.palette.steep,
      })
  }, [map, isLoaded, placed, look, style])
  useEffect(() => {
    if (!isLoaded) painted.current = style?.look
  }, [isLoaded, style])
  if (!placed) return null
  return (
    <>
      <MapTerrain
        id="ski"
        dem={DEM}
        terrain={terrain}
        exaggeration={exaggeration}
        hillshadeIntensity={shading}
        // One pair for good: a change of these adds the terrain again. The look's own go on above.
        hillshadeShadowColor={WINTER.shadow}
        hillshadeHighlightColor={WINTER.highlight}
        beforeId={beforeId}
        sky={look.sky}
      />
      <Contours beforeId={beforeId} visible={winter && contours} palette={look.palette} />
      <SkiForest
        treeSource={treeSource}
        coverUrl={coverUrl}
        treesUrl={treesUrl}
        beforeId="ski-hillshade"
        treesBeforeId={treesBeforeId}
        visible={winter}
        trees={trees}
        palette={look.palette}
        tint={look.trees}
      />
    </>
  )
}
